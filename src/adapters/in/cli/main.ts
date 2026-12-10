#!/usr/bin/env -S node --experimental-strip-types
// Entry point of the terminal interface.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createIsolation } from "../../out/git/worktree.ts";
import { localMachine } from "../../out/local.ts";
import { loadMethodology } from "../../out/storage/methodology-file.ts";
import { listSessions, sessionFile } from "../../out/storage/session-files.ts";
import { projectSetup } from "../../out/storage/project-setup.ts";
import { userSettings } from "../../out/storage/user-settings.ts";
import { FileTaskRegistry } from "../../out/storage/task-files.ts";
import { activeModel, piCatalog } from "../../out/model/pi-ai.ts";
import { memtraceSettings, memtraceTelemetry } from "../../out/telemetry/memtrace.ts";
import { observedRegistry } from "../../../application/telemetry.ts";
import { Session } from "../../../application/agent/session.ts";
import { currentCommit, type Workspace } from "../../../application/workspace.ts";
import type { FlowDependencies } from "../../../application/flow.ts";
import { runInit } from "../../../application/init.ts";
import { runSetup } from "../../../application/setup.ts";
import { runChecks } from "../../../application/verify.ts";
import { preexistingChangesOnResume } from "../../../application/preexisting-changes.ts";
import { chooseSession } from "./commands/resume.ts";
import { runAndShowTurn, continueWhileStepLimited } from "./turn.ts";
import { repl } from "./repl.ts";
import { logo, welcome } from "./ui/banner.ts";
import { terminalPrompter } from "./ui/prompt.ts";
import { activityLine, history } from "./ui/render.ts";
import { openTerminal } from "./ui/terminal.ts";

const root = process.cwd();
const setup = () => runSetup(terminalPrompter(), userSettings(), piCatalog());
const USAGE = `Usage:
  weldon          start working on the project in this folder
  weldon --resume [id]  choose a past session of this folder and continue it
  weldon init     choose the methodology for this project
  weldon setup    choose the model, API key and personal methodology
  weldon --version, -v  print the version and exit`;

const resume = process.argv[2] === "--resume";
const subcommand = resume ? undefined : process.argv[2];
if (subcommand === "--version" || subcommand === "-v") {
  const pkg = JSON.parse(readFileSync(join(fileURLToPath(new URL("../../../..", import.meta.url)), "package.json"), "utf8"));
  console.log(pkg.version);
  process.exit(0);
}
try {
  if (subcommand === "setup" || subcommand === "init") console.log(logo());
  if (subcommand === "setup") await setup();
  else if (subcommand === "init") await runInit(terminalPrompter(), projectSetup(root));
  else if (subcommand) console.log(USAGE);
  // First run: configure before anything else.
  else if (process.stdin.isTTY && !process.env.WELDON_MODEL && !existsSync(join(homedir(), ".weldon", "config.yaml"))) {
    console.log(logo());
    await setup();
    process.exit(0);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
if (subcommand) process.exit(["setup", "init", "help", "--help", "-h"].includes(subcommand) ? 0 : 1);

// From here on, only wiring: build each piece and hand it to whoever uses it.
const model = activeModel();
const sessions = join(homedir(), ".weldon", "sessions", root.replace(/[/\\:]/g, "-"));
const sessionId = resume ? await chooseSession(listSessions(sessions), process.argv[3]) : randomUUID().slice(0, 8);
const confirm = (question: string) => terminal.confirm(question);
const machine = localMachine(confirm);
const workspace: Workspace = {
  ...machine,
  root,
  registry: new FileTaskRegistry(root),
  methodology: loadMethodology(root),
  sessionId,
  preexistingChanges: new Set(machine.repository.uncommittedFiles(root)),
  confirm,
};
const session = new Session(sessionFile(join(sessions, `${sessionId}.jsonl`)));
// What this session left uncommitted is still its own work.
if (resume) workspace.preexistingChanges = preexistingChangesOnResume(workspace, session.uncommittedFiles);
// Back to the unfinished task this session was working on.
if (resume) workspace.activeTaskId = workspace.registry.list().findLast((t) => t.meta.sessions.includes(sessionId))?.meta.id;
// Off unless the user's configuration turns it on.
const memtrace = memtraceSettings();
if (memtrace) {
  workspace.telemetry = await memtraceTelemetry(memtrace, { sessionId, taskId: () => workspace.activeTaskId });
  workspace.registry = observedRegistry(workspace.registry, workspace.telemetry);
}
const { telemetry } = workspace;
const terminal = openTerminal(telemetry && (() => telemetry.close()));

const delivery = workspace.methodology.delivery ?? "pr";
// Without a commit there is nothing to branch from.
const isolation = delivery !== "none" && currentCommit(workspace) ? createIsolation(workspace, root, delivery) : undefined;

const log: string[] = [];
const flow: FlowDependencies = {
  isolation,
  workspace,
  ui: terminal,
  userName: userInfo().username,
  async sendToAgent(message) {
    let stopped = false;
    const once = (next: string) =>
      terminal.cancellable(async (signal) => {
        isolation?.switchToActiveTaskFolder();
        const limited = await runAndShowTurn(next, { provider: model.provider, workspace, session, signal }, log);
        stopped = signal.aborted;
        return limited;
      });
    await continueWhileStepLimited(message, once, terminal);
    return !stopped;
  },
  runChecks: (id) =>
    terminal.cancellable(async (signal) => {
      isolation?.switchToActiveTaskFolder();
      const activity = activityLine();
      activity.show("Running checks");
      try {
        return await runChecks(workspace, id, signal);
      } finally {
        activity.hide();
      }
    }),
};

console.log(welcome(model.name, root));
if (resume) console.log(`\n${history(session.messages)}`);
await repl({ flow, session, model, terminal, log });
terminal.close();
