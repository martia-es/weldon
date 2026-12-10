#!/usr/bin/env -S node --experimental-strip-types
// Entry point of the terminal interface. Read `main` at the bottom first:
//   runSubcommand (init, setup, --version) or startConversation (openWorkspace → openTerminal → createFlow → repl).
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chooseSession } from "./adapters/in/cli/commands/resume.ts";
import { repl } from "./adapters/in/cli/repl.ts";
import { continueWhileStepLimited, runAndShowTurn } from "./adapters/in/cli/turn.ts";
import { logo, welcome } from "./adapters/in/cli/ui/banner.ts";
import { terminalPrompter } from "./adapters/in/cli/ui/prompt.ts";
import { activityLine, history } from "./adapters/in/cli/ui/render.ts";
import { openTerminal, type Terminal } from "./adapters/in/cli/ui/terminal.ts";
import { createIsolation } from "./adapters/out/git/worktree.ts";
import { localMachine } from "./adapters/out/local.ts";
import { activeModel, piCatalog } from "./adapters/out/model/pi-ai.ts";
import { loadMethodology } from "./adapters/out/storage/methodology-file.ts";
import { projectSetup } from "./adapters/out/storage/project-setup.ts";
import { listSessions, sessionFile } from "./adapters/out/storage/session-files.ts";
import { FileTaskRegistry } from "./adapters/out/storage/task-files.ts";
import { userSettings } from "./adapters/out/storage/user-settings.ts";
import { memtraceSettings, memtraceTelemetry } from "./adapters/out/telemetry/memtrace.ts";
import { Session } from "./application/agent/session.ts";
import { preexistingChangesOnResume } from "./application/git/preexisting-changes.ts";
import { runInit } from "./application/onboarding/init.ts";
import { runSetup } from "./application/onboarding/setup.ts";
import { observedRegistry } from "./application/runtime/telemetry.ts";
import type { FlowDependencies } from "./application/workflow/flow.ts";
import { runChecks } from "./application/workflow/verify.ts";
import { currentCommit, type Workspace } from "./application/workflow/workspace.ts";
import type { ActiveModel } from "./ports/model.ts";

const root = process.cwd();
const setup = () => runSetup(terminalPrompter(), userSettings(), piCatalog());
const USAGE = `Usage:
  weldon          start working on the project in this folder
  weldon --resume [id]  choose a past session of this folder and continue it
  weldon init     choose the methodology for this project
  weldon setup    choose the model, API key and personal methodology
  weldon --version, -v  print the version and exit`;

function printVersion(): void {
  const pkg = JSON.parse(
    readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), "package.json"), "utf8"),
  );
  console.log(pkg.version);
}

const isFirstRun = () =>
  process.stdin.isTTY && !process.env.WELDON_MODEL && !existsSync(join(homedir(), ".weldon", "config.yaml"));

/** Runs `weldon <subcommand>` and returns the exit code. */
async function runSubcommand(subcommand: string): Promise<number> {
  if (subcommand === "--version" || subcommand === "-v") {
    printVersion();
    return 0;
  }
  if (subcommand === "setup" || subcommand === "init") console.log(logo());
  if (subcommand === "setup") await setup();
  else if (subcommand === "init") await runInit(terminalPrompter(), projectSetup(root));
  else console.log(USAGE);
  return ["setup", "init", "help", "--help", "-h"].includes(subcommand) ? 0 : 1;
}

/** The project and the session being worked on, new or resumed. */
function openWorkspace(
  sessionId: string,
  session: Session,
  resumed: boolean,
  confirm: Workspace["confirm"] & {},
): Workspace {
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
  if (resumed) {
    // What this session left uncommitted is still its own work.
    workspace.preexistingChanges = preexistingChangesOnResume(workspace, session.uncommittedFiles);
    // Back to the unfinished task this session was working on.
    workspace.activeTaskId = workspace.registry
      .list()
      .findLast((task) => task.meta.sessions.includes(sessionId))?.meta.id;
  }
  return workspace;
}

/** Off unless the user's configuration turns it on. */
async function enableTelemetry(workspace: Workspace): Promise<void> {
  const settings = memtraceSettings();
  if (!settings) return;
  workspace.telemetry = await memtraceTelemetry(settings, {
    sessionId: workspace.sessionId,
    taskId: () => workspace.activeTaskId,
  });
  workspace.registry = observedRegistry(workspace.registry, workspace.telemetry);
}

/** Connects the decisions of the human with the agent, the checks and the worktrees. */
function createFlow(
  workspace: Workspace,
  session: Session,
  model: ActiveModel,
  terminal: Terminal,
  log: string[],
): FlowDependencies {
  const delivery = workspace.methodology.delivery ?? "pr";
  // Without a commit there is nothing to branch from.
  const isolation =
    delivery !== "none" && currentCommit(workspace) ? createIsolation(workspace, root, delivery) : undefined;

  return {
    isolation,
    workspace,
    ui: terminal,
    userName: userInfo().username,
    async sendToAgent(message) {
      let stopped = false;
      const runOnce = (next: string) =>
        terminal.cancellable(async (signal) => {
          isolation?.switchToActiveTaskFolder();
          const reachedStepLimit = await runAndShowTurn(
            next,
            { provider: model.provider, workspace, session, signal },
            log,
          );
          stopped = signal.aborted;
          return reachedStepLimit;
        });
      await continueWhileStepLimited(message, runOnce, terminal);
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
}

async function startConversation(resumed: boolean, wantedSessionId: string | undefined): Promise<void> {
  const model = activeModel();
  const sessionsFolder = join(homedir(), ".weldon", "sessions", root.replace(/[/\\:]/g, "-"));
  const sessionId = resumed
    ? await chooseSession(listSessions(sessionsFolder), wantedSessionId)
    : randomUUID().slice(0, 8);
  const session = new Session(sessionFile(join(sessionsFolder, `${sessionId}.jsonl`)));

  // The terminal opens later; nothing is confirmed before that.
  let terminal: Terminal;
  const workspace = openWorkspace(sessionId, session, resumed, (question) => terminal.confirm(question));
  await enableTelemetry(workspace);
  const { telemetry } = workspace;
  terminal = openTerminal(telemetry && (() => telemetry.close()));

  const log: string[] = [];
  const flow = createFlow(workspace, session, model, terminal, log);
  console.log(welcome(model.name, root));
  if (resumed) console.log(`\n${history(session.messages)}`);
  await repl({ flow, session, model, terminal, log });
  terminal.close();
}

async function main(): Promise<void> {
  const [first, second] = process.argv.slice(2);
  const resumed = first === "--resume";
  const subcommand = resumed ? undefined : first;
  try {
    if (subcommand) process.exit(await runSubcommand(subcommand));
    // First run: configure before anything else.
    if (isFirstRun()) {
      console.log(logo());
      await setup();
      process.exit(0);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
  await startConversation(resumed, second);
}

await main();
