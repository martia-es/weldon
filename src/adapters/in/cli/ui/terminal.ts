// Owns the keyboard: the line reader, the menus and Ctrl+C.
import { createInterface, type Interface } from "node:readline/promises";
import * as clack from "@clack/prompts";
import type { FlowUI } from "../../../../ports/flow-ui.ts";
import type { Option } from "./prompt.ts";
import { holdActivity, wrap } from "./render.ts";

export interface Menus extends FlowUI {
  /** Like `choose`, filtering as the user types. */
  search(question: string, options: Option<string>[]): Promise<string | undefined>;
}

export interface Terminal extends Menus {
  /** Replaced after every menu, so do not keep a reference to it. */
  readonly reader: Interface;
  confirm(question: string): Promise<boolean>;
  /** Runs `work` so that Ctrl+C stops it instead of exiting. */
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
    get reader() {
      return reader;
    },
    print: (text) => console.log(text),
    wrap: (text) => wrap(text),
    // Without a terminal there is nobody to choose.
    choose: async <T>(message: string, options: Option<T>[]) =>
      process.stdin.isTTY
        ? menu<T>(() => clack.select<T>({ message, options: options as Parameters<typeof clack.select<T>>[0]["options"] }))
        : undefined,
    input: (message) => menu<string>(() => clack.text({ message })),
    search: (message, options) => menu<string>(() => clack.autocomplete<string>({ message, options })),
    async confirm(question) {
      const resume = holdActivity();
      try {
        return (await reader.question(`\n${question} [y/N] `)).trim().toLowerCase() === "y";
      } finally {
        resume();
      }
    },
    async cancellable(work) {
      running = new AbortController();
      try {
        return await work(running.signal);
      } finally {
        running = undefined;
      }
    },
    close: () => reader.close(),
  };
}
