#!/usr/bin/env -S node --experimental-strip-types
// Temporary line-based interface to try the agent until the Ink interface exists.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { styleText } from "node:util";
import { findSession, runTurn, Session } from "./agent.ts";
import { logo, welcome } from "./banner.ts";
import { dirtyFiles } from "./code-tools.ts";
import { advance, readyToApprove, reject, type FlowDeps } from "./flow.ts";
import { HELP, nextStep, placeholder } from "./guide.ts";
import { runInit } from "./init.ts";
import { boxedQuestion } from "./input-box.ts";
import { loadMethodology } from "./methodology.ts";
import * as clack from "@clack/prompts";
import { terminalPrompter, type Option } from "./prompt.ts";
import { loadProvider } from "./provider.ts";
import { TaskRegistry } from "./registry.ts";
import { reply } from "./render.ts";
import { runSetup } from "./setup.ts";
import { openQuestions, serializeTask } from "./task.ts";
import { activate, activeTask, type Workspace } from "./workspace.ts";
import { runChecks } from "./verify.ts";

const root = process.cwd();
const USAGE = `Usage:
  weldon          start working on the project in this folder
  weldon --resume [id]  continue the last session in this folder, or the given one
  weldon init     choose the methodology for this project
  weldon setup    choose the model, API key and personal methodology`;

const resume = process.argv[2] === "--resume";
const subcommand = resume ? undefined : process.argv[2];
try {
  if (subcommand === "setup" || subcommand === "init") console.log(logo());
  if (subcommand === "setup") await runSetup(terminalPrompter());
  else if (subcommand === "init") await runInit(terminalPrompter(), root);
  else if (subcommand) console.log(USAGE);
  // First run: configure before anything else.
  else if (process.stdin.isTTY && !process.env.WELDON_MODEL && !existsSync(join(homedir(), ".weldon", "config.yaml"))) {
    console.log(logo());
    await runSetup(terminalPrompter());
    process.exit(0);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
if (subcommand) process.exit(["setup", "init", "help", "--help", "-h"].includes(subcommand) ? 0 : 1);

const { provider, name } = loadProvider();
const sessions = join(homedir(), ".weldon", "sessions", root.replace(/[/\\:]/g, "-"));
let sessionId: string = randomUUID().slice(0, 8);
if (resume) {
  try {
    sessionId = findSession(sessions, process.argv[3]);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
const workspace: Workspace = {
  root,
  registry: new TaskRegistry(root),
  methodology: loadMethodology(root),
  sessionId,
  baseline: new Set(dirtyFiles(root)),
  confirm: async (question) => (await terminal.question(`${question} [y/N] `)).trim().toLowerCase() === "y",
  revision() {
    try {
      return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      return undefined;
    }
  },
};
const session = new Session(join(sessions, `${sessionId}.jsonl`));
// Back to the unfinished task this session was working on.
if (resume) workspace.activeTaskId = workspace.registry.list().findLast((t) => t.meta.sessions.includes(sessionId))?.meta.id;
let running: AbortController | undefined;
function openTerminal() {
  const next = createInterface({ input: process.stdin, output: process.stdout });
  next.on("SIGINT", () => (running ? running.abort() : next.close()));
  next.on("close", quit);
  return next;
}
function quit() {
  // Erases the placeholder.
  if (process.stdout.isTTY) process.stdout.write("\x1b[J\n");
  process.exit(0);
}
let terminal = openTerminal();
// Intermediate steps since the last message the user wrote.
const log: string[] = [];
const details = () => log.join("\n") || "Nothing to expand yet.";

/** Menus need the keyboard to themselves, so the line reader is closed meanwhile. */
async function menu<T>(show: () => Promise<T | symbol>): Promise<T | undefined> {
  terminal.off("close", quit);
  terminal.close();
  try {
    const answer = await show();
    return clack.isCancel(answer) ? undefined : (answer as T);
  } finally {
    terminal = openTerminal();
  }
}

async function cancellable<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  running = new AbortController();
  try {
    return await work(running.signal);
  } finally {
    running = undefined;
  }
}

const flow: FlowDeps = {
  workspace,
  by: userInfo().username,
  turn: (message) =>
    cancellable(async (signal) => {
      const answer = reply(log);
      let show = true;
      try {
        await runTurn(message, { provider, workspace, session, signal, onText: answer.text, onTool: answer.tool });
        const task = activeTask(workspace);
        // The menus that follow say the same as the model's questions or recap.
        const asking = task?.meta.status === "definition" && process.stdin.isTTY && openQuestions(task.body).length > 0;
        show = !(asking || (answer.wroteTask && task?.meta.status === "definition" && readyToApprove(task, workspace.methodology)));
      } finally {
        answer.finish(show);
      }
      return !signal.aborted;
    }),
  checks: (id) => cancellable((signal) => runChecks(workspace, id, signal)),
  ui: {
    print: (text) => console.log(text),
    // Without a terminal there is nobody to choose.
    choose: async <T>(message: string, options: Option<T>[]) =>
      process.stdin.isTTY
        ? menu<T>(() => clack.select<T>({ message, options: options as Parameters<typeof clack.select<T>>[0]["options"] }))
        : undefined,
    input: (message) => menu<string>(() => clack.text({ message })),
  },
};

console.log(welcome(name, root));
if (resume) console.log(`Resumed session ${sessionId} (${session.messages.length} messages).`);
let shown = "";
for (;;) {
  const task = activeTask(workspace);
  // Only when it changes, so it does not repeat after every reply.
  const hint = nextStep(task, workspace.methodology, workspace.registry.list().length);
  if (hint !== shown) console.log(`\n${styleText("cyan", "Next:")} ${(shown = hint)}`);
  const status = `${task ? `${task.meta.id} · ${task.meta.status}` : "no task"} · /help · Ctrl+C to exit`;
  const input = (await boxedQuestion(terminal, status, placeholder(task), details)).trim();
  const [command, argument] = input.split(/\s+/);
  try {
    if (!input) continue;
    else if (command === "/quit") break;
    else if (command === "/help") {
      console.log(HELP);
      shown = "";
    }
    else if (command === "/details") console.log(details());
    else if (command === "/board") {
      for (const t of workspace.registry.list()) console.log(`${t.meta.id}  ${t.meta.blocked ? "blocked" : t.meta.status}  ${t.meta.title}`);
    } else if (command === "/task") {
      activate(workspace, argument ?? "");
      console.log(serializeTask(activeTask(workspace)!));
      await advance(flow);
    } else if (command === "/reject") {
      const why = input.slice("/reject".length).trim();
      if (task?.meta.status !== "verify" || !why) console.log("Usage, with a task in verify: /reject <reason>");
      else if (await reject(flow, task.meta.id, why)) await advance(flow);
    } else if (command === "/approve") {
      // Brings back a menu that was dismissed.
      await advance(flow);
    } else if (command!.startsWith("/")) console.log(`Unknown command: ${command}`);
    else {
      log.length = 0;
      if (await flow.turn(input)) await advance(flow);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
  }
}
terminal.close();
