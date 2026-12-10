// Owns the keyboard: the line reader, the menus and Ctrl+C.
import { createInterface, type Interface } from "node:readline/promises";
import * as clack from "@clack/prompts";
import type { TaskDecisionUI } from "../../../../application/user-interface/task-decision-ui.ts";
import type { Task } from "../../../../domain/task/task.ts";
import type { Methodology } from "../../../../domain/workflow/methodology.ts";
import { type BoardChoice, boardView } from "./ink/board.ts";
import { type InputOptions, inputView } from "./ink/input.ts";
import { mount } from "./ink/mount.ts";
import { pauseActivity, userLine, wrap } from "./render-conversation.ts";
import { colorDiff } from "./render-views.ts";
import type { Option } from "./setup-prompts.ts";

export interface Menus extends TaskDecisionUI {
  /** Like `choose`, filtering as the user types. */
  search(question: string, options: Option<string>[]): Promise<string | undefined>;
  /** The navigable board. Absent without a terminal. */
  board?(tasks: Task[], methodology: Methodology): Promise<BoardChoice>;
}

export interface Terminal extends Menus {
  /** The next line the user writes. */
  ask(options: Omit<InputOptions, "history">): Promise<string>;
  confirm(question: string): Promise<boolean>;
  /** Runs `work` so that Esc or Ctrl+C stop it instead of exiting. */
  cancellable<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T>;
  close(): void;
}

/** `beforeExit` is awaited however the user leaves. */
export function openTerminal(beforeExit?: () => Promise<void>): Terminal {
  let running: AbortController | undefined;

  function quit(): void {
    // Erases the placeholder.
    if (process.stdout.isTTY) process.stdout.write("\x1b[J\n");
    if (beforeExit) void beforeExit().finally(() => process.exit(0));
    else process.exit(0);
  }

  function open(): Interface {
    const next = createInterface({ input: process.stdin, output: process.stdout });
    next.on("SIGINT", () => (running ? running.abort() : next.close()));
    next.on("close", quit);
    return next;
  }
  let reader = open();
  const history: string[] = [];
  const interactive = !!(process.stdin.isTTY && process.stdout.isTTY);

  /** Menus need the keyboard to themselves, so the line reader is closed meanwhile. */
  async function menu<T>(show: () => Promise<T | symbol>): Promise<T | undefined> {
    reader.off("close", quit);
    reader.close();
    try {
      const answer = await show();
      return clack.isCancel(answer) ? undefined : (answer as T);
    } finally {
      reader = open();
    }
  }

  return {
    async ask(options) {
      if (!interactive) return reader.question(`\n${options.status} > `);
      const text = await menu<string | undefined>(() => mount(inputView({ ...options, history })));
      if (text === undefined) {
        quit();
        // Nothing else must happen while leaving.
        return new Promise<never>(() => {});
      }
      if (text && text !== "/") {
        history.push(text);
        console.log(`\n${userLine(text)}`);
      }
      return text;
    },
    board: interactive
      ? (tasks, methodology) => menu<BoardChoice>(() => mount(boardView(tasks, methodology)))
      : undefined,
    diff: (text) => console.log(colorDiff(text)),
    print: (text) => console.log(text),
    wrap: (text) => wrap(text),
    // Without a terminal there is nobody to choose.
    choose: async <T>(message: string, options: Option<T>[]) =>
      process.stdin.isTTY
        ? menu<T>(() =>
            clack.select<T>({
              message,
              options: options as Parameters<typeof clack.select<T>>[0]["options"],
            }),
          )
        : undefined,
    input: (message) => menu<string>(() => clack.text({ message })),
    search: (message, options) => menu<string>(() => clack.autocomplete<string>({ message, options })),
    async confirm(question) {
      const resume = pauseActivity();
      try {
        return (await reader.question(`\n${question} [y/N] `)).trim().toLowerCase() === "y";
      } finally {
        resume();
      }
    },
    async cancellable(work) {
      const controller = new AbortController();
      running = controller;
      const onKey = (_: string, key?: { name?: string }) => key?.name === "escape" && controller.abort();
      process.stdin.on("keypress", onKey);
      try {
        return await work(controller.signal);
      } finally {
        process.stdin.off("keypress", onKey);
        running = undefined;
      }
    },
    close: () => reader.close(),
  };
}
