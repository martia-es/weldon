#!/usr/bin/env -S node --experimental-strip-types
// Entry point of the terminal interface. Read `main` at the bottom first:
//   runSubcommand (init, setup, --version) or startConversation (openWorkspace → openTerminal → createFlow → repl).
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { repl, sendToAgent } from "./adapters/in/cli/conversation.ts";
import { chooseSession } from "./adapters/in/cli/resume-session.ts";
import { runSandboxCommand } from "./adapters/in/cli/sandbox-command.ts";
import { logo, welcome } from "./adapters/in/cli/ui/banner.ts";
import { activityLine, history } from "./adapters/in/cli/ui/render-conversation.ts";
import { terminalPrompter } from "./adapters/in/cli/ui/setup-prompts.ts";
import { openTerminal, type Terminal } from "./adapters/in/cli/ui/terminal.ts";
import { loadMethodology } from "./adapters/out/configuration/methodology-file.ts";
import { projectSetup } from "./adapters/out/configuration/project-setup.ts";
import { userSettings } from "./adapters/out/configuration/user-settings.ts";
import { createContainerIsolation } from "./adapters/out/container/container-isolation.ts";
import { createEnvironment } from "./adapters/out/environment.ts";
import { createIsolation } from "./adapters/out/git/worktree.ts";
import { activeModel, piCatalog } from "./adapters/out/models/pi-ai.ts";
import { listSessions, sessionFile } from "./adapters/out/sessions/session-files.ts";
import { FileTaskRegistry } from "./adapters/out/tasks/task-files.ts";
import { otlpTelemetry, telemetrySettings } from "./adapters/out/telemetry/otlp.ts";
import { Session } from "./application/agent/session.ts";
import { preexistingChangesOnResume } from "./application/git/preexisting-changes.ts";
import { runSetup } from "./application/onboarding/configure-weldon.ts";
import { runInit } from "./application/onboarding/initialize-project.ts";
import { observedRegistry } from "./application/telemetry/observe-application.ts";
import type { TaskDecisionDependencies } from "./application/workflow/decisions/decision-context.ts";
import { runChecks } from "./application/workflow/task-review.ts";
import { currentCommit, type Workspace } from "./application/workflow/workspace.ts";
import type { ActiveModel } from "./ports/language-model.ts";

const root = process.cwd();
const setup = () => runSetup(terminalPrompter(), userSettings(), piCatalog());
const USAGE = `Usage:
  weldon          start working on the project in this folder
  weldon --resume [id]  choose a past session of this folder and continue it
  weldon init     choose the methodology for this project
  weldon sandbox  inspect the containers of this project (weldon sandbox list)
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
  if (subcommand === "sandbox") return runSandboxCommand(process.argv.slice(3), root);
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
  const environment = createEnvironment(confirm);
  const workspace: Workspace = {
    ...environment,
    root,
    registry: new FileTaskRegistry(root),
    methodology: loadMethodology(root),
    sessionId,
    preexistingChanges: new Set(environment.repository.uncommittedFiles(root)),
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
  const settings = telemetrySettings();
  if (!settings) return;
  const context = {
    sessionId: workspace.sessionId,
    taskId: () => workspace.activeTaskId,
    revision: currentCommit(workspace),
  };
  workspace.telemetry =
    settings.backend === "memtrace"
      ? await (await import("./adapters/out/telemetry/memtrace.ts")).memtraceTelemetry(settings, context)
      : await otlpTelemetry(settings, context);
  workspace.registry = observedRegistry(workspace.registry, workspace.telemetry);
}

/** Connects the decisions of the human with the agent, the checks and the worktrees. */
function createFlow(
  workspace: Workspace,
  session: Session,
  model: ActiveModel,
  terminal: Terminal,
  log: string[],
): TaskDecisionDependencies {
  const delivery = workspace.methodology.delivery ?? "pr";
  // Without a commit there is nothing to branch from.
  if (workspace.methodology.sandbox === "container" && !currentCommit(workspace))
    throw new Error("`sandbox: container` needs a Git repository with at least one commit");
  const create = workspace.methodology.sandbox === "container" ? createContainerIsolation : createIsolation;
  const isolation =
    delivery !== "none" && currentCommit(workspace) ? create(workspace, root, delivery) : undefined;

  return {
    isolation,
    workspace,
    ui: terminal,
    userName: userInfo().username,
    sendToAgent: (message) => sendToAgent(message, { workspace, session, model, terminal, isolation, log }),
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
