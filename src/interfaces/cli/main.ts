#!/usr/bin/env -S node --experimental-strip-types
// Temporary line-based interface to try the agent until the Ink interface exists.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { styleText } from "node:util";
import { listSessions, notice, runTurn, Session } from "../../agent/loop.ts";
import { logo, welcome } from "./ui/banner.ts";
import { dirtyFiles } from "../../execution/code-tools.ts";
import { advance, readyToApprove, reject, type FlowDeps } from "./flows/flow.ts";
import { commands, HELP, nextStep, placeholder } from "./flows/guide.ts";
import { runInit } from "./commands/init.ts";
import { boxedQuestion } from "./ui/input-box.ts";
import { block, cancel, reopen, unblock } from "../../core/workflow/lifecycle.ts";
import { loadMethodology } from "../../core/workflow/methodology.ts";
import * as clack from "@clack/prompts";
import { terminalPrompter, type Option } from "./ui/prompt.ts";
import { loadProvider } from "../../agent/provider.ts";
import { TaskRegistry } from "../../core/task/registry.ts";
import { history, reply } from "./ui/render.ts";
import { runSetup } from "./commands/setup.ts";
import { openQuestions, isClosed, serializeTask } from "../../core/task/task.ts";
import { activate, activeTask, type Workspace } from "../../core/workspace.ts";
import { runChecks } from "../../execution/verify.ts";
import { isolation } from "../../execution/worktree.ts";

const root = process.cwd();
const USAGE = `Usage:
  weldon          start working on the project in this folder
  weldon --resume [id]  choose a past session of this folder and continue it
  weldon init     choose the methodology for this project
  weldon setup    choose the model, API key and personal methodology
  weldon --version, -v  print the version and exit`;

const resume = process.argv[2] === "--resume";
const subcommand = resume ? undefined : process.argv[2];
if (subcommand === "--version" || subcommand === "-v") {
  const pkg = JSON.parse(readFileSync(join(fileURLToPath(new URL("../../..", import.meta.url)), "package.json"), "utf8"));
  console.log(pkg.version);
  process.exit(0);
}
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
  const past = listSessions(sessions);
  const wanted = process.argv[3];
  let chosen = wanted ? past.find((s) => s.id === wanted)?.id : past[0]?.id;
  if (!chosen) {
    console.error(wanted ? `Session not found in this project: ${wanted}` : "There are no sessions to resume in this project");
    process.exit(1);
  }
  if (!wanted && process.stdin.isTTY) {
    const short = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);
    const answer = await clack.select<string>({
      message: "Which conversation do you want to continue?",
      maxItems: 10,
      options: past.map((s) => ({
        value: s.id,
        label: `${s.used.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}  ${short(s.title)}`,
        hint: s.last && s.last !== s.title ? `last: ${short(s.last)}` : undefined,
      })),
    });
    if (clack.isCancel(answer)) process.exit(0);
    chosen = answer;
  }
  sessionId = chosen;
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
      return execFileSync("git", ["rev-parse", "HEAD"], { cwd: workspace.root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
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

const delivery = workspace.methodology.delivery ?? "pr";
// Without a commit there is nothing to branch from.
const trees = delivery !== "none" && workspace.revision() ? isolation(workspace, root, delivery) : undefined;

const flow: FlowDeps = {
  trees,
  workspace,
  by: userInfo().username,
  turn: (message) =>
    cancellable(async (signal) => {
      trees?.sync();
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
  checks: (id) => cancellable((signal) => (trees?.sync(), runChecks(workspace, id, signal))),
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

const closed = () => workspace.registry.list(true).filter((t) => isClosed(t.meta.status));

/** Records a command in the transcript, so the model knows about it. */
function report(result: string): void {
  console.log(result);
  session.add(notice(`The user ran a command: ${result}`));
}

/** The command menu, plus whatever argument the chosen command needs. Empty when dismissed. */
async function pickCommand(): Promise<string> {
  const task = activeTask(workspace);
  const tasks = workspace.registry.list();
  const command = await menu<string>(() => clack.autocomplete<string>({ message: "Command", options: commands(task, tasks.length, closed().length, tasks.filter((t) => t.meta.blocked).length) }));
  if (command === "/task") {
    const options = tasks.map((t) => ({ value: t.meta.id, label: `${t.meta.id}  ${t.meta.title}`, hint: t.meta.status }));
    const id = await menu<string>(() => clack.select<string>({ message: "Which task?", options }));
    return id ? `/task ${id}` : "";
  }
  if (command === "/unblock" || command === "/reopen") {
    const found = command === "/unblock" ? tasks.filter((t) => t.meta.blocked) : closed();
    const options = found.map((t) => ({ value: t.meta.id, label: `${t.meta.id}  ${t.meta.title}`, hint: t.meta.status }));
    const id = await menu<string>(() => clack.select<string>({ message: "Which task?", options }));
    return id ? `${command} ${id}` : "";
  }
  if (command === "/block" || command === "/cancel") {
    const why = await menu<string>(() => clack.text({ message: "Why?" }));
    return why?.trim() ? `${command} ${why.trim()}` : "";
  }
  if (command === "/reject") {
    const why = await menu<string>(() => clack.text({ message: "What is wrong?" }));
    return why?.trim() ? `/reject ${why.trim()}` : "";
  }
  return command ?? "";
}

console.log(welcome(name, root));
if (resume) console.log(`\n${history(session.messages)}`);
let shown = "";
for (;;) {
  const task = activeTask(workspace);
  // Only when it changes, so it does not repeat after every reply.
  const hint = nextStep(task, workspace.methodology, workspace.registry.list().length);
  if (hint !== shown) console.log(`\n${styleText("cyan", "Next:")} ${(shown = hint)}`);
  const status = `${task ? `${task.meta.id} · ${task.meta.status}` : "no task"} · /help · Ctrl+C to exit`;
  let input = (await boxedQuestion(terminal, status, placeholder(task), details)).trim();
  if (input === "/" && process.stdin.isTTY) input = await pickCommand();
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
    } else if (command === "/block") {
      const why = input.slice(command.length).trim();
      if (!task || !why) console.log("Usage, with an open task: /block <reason>");
      else {
        const until = await flow.ui.input("What would unblock it?");
        if (until?.trim()) report(block(workspace, task.meta.id, why, until.trim()));
      }
    } else if (command === "/unblock") {
      const id = argument ?? task?.meta.id;
      if (!id) console.log("Usage: /unblock <id>");
      else {
        report(unblock(workspace, id));
        activate(workspace, id);
        await advance(flow);
      }
    } else if (command === "/cancel") {
      const why = input.slice(command.length).trim();
      if (!task || !why) console.log("Usage, with an open task: /cancel <reason>");
      else report(cancel(workspace, task.meta.id, why));
    } else if (command === "/reopen") {
      if (!argument) console.log("Usage: /reopen <id>");
      else {
        const why = input.split(/\s+/).slice(2).join(" ") || (await flow.ui.input("Why reopen it?"))?.trim();
        if (why) {
          report(reopen(workspace, argument, why));
          activate(workspace, argument);
        }
      }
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
