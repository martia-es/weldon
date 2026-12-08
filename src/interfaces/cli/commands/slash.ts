// What each "/" command does. A new command is a new entry here, plus its line in `guide.ts`.
import { notice, type Session } from "../../../agent/session.ts";
import { serializeTask, type Task } from "../../../core/task/task.ts";
import { block, cancel, reopen, unblock } from "../../../core/workflow/lifecycle.ts";
import { activate, activeTask } from "../../../core/workspace.ts";
import { advance, reject, type FlowDeps } from "../../../application/flow.ts";
import { HELP } from "../guide.ts";

export interface CommandContext {
  flow: FlowDeps;
  session: Pick<Session, "add">;
  /** The active task when the command was typed. */
  task: Task | undefined;
  /** The steps the agent took. */
  details(): string;
}

export interface Typed {
  /** First word after the command. */
  argument: string | undefined;
  /** Everything after the command. */
  text: string;
}

/** What the loop must do afterwards: leave, or show the next step again. */
export type Outcome = "quit" | "repeat-hint" | void;

type Command = (context: CommandContext, typed: Typed) => Outcome | Promise<Outcome>;

/** Records a command in the transcript, so the model knows about it. */
function report({ flow, session }: CommandContext, result: string): void {
  flow.ui.print(result);
  session.add(notice(`The user ran a command: ${result}`));
}

const COMMANDS = new Map<string, Command>([
  ["/quit", () => "quit"],
  ["/help", ({ flow }) => {
    flow.ui.print(HELP);
    return "repeat-hint";
  }],
  ["/details", ({ flow, details }) => flow.ui.print(details())],
  ["/board", ({ flow }) => {
    for (const { meta } of flow.workspace.registry.list()) flow.ui.print(`${meta.id}  ${meta.blocked ? "blocked" : meta.status}  ${meta.title}`);
  }],
  ["/task", async ({ flow }, { argument }) => {
    activate(flow.workspace, argument ?? "");
    flow.ui.print(serializeTask(activeTask(flow.workspace)!));
    await advance(flow);
  }],
  ["/block", async (context, { text }) => {
    const { flow, task } = context;
    if (!task || !text) return flow.ui.print("Usage, with an open task: /block <reason>");
    const until = await flow.ui.input("What would unblock it?");
    if (until?.trim()) report(context, block(flow.workspace, task.meta.id, text, until.trim()));
  }],
  ["/unblock", async (context, { argument }) => {
    const { flow, task } = context;
    const id = argument ?? task?.meta.id;
    if (!id) return flow.ui.print("Usage: /unblock <id>");
    report(context, unblock(flow.workspace, id));
    activate(flow.workspace, id);
    await advance(flow);
  }],
  ["/cancel", (context, { text }) => {
    const { flow, task } = context;
    if (!task || !text) return flow.ui.print("Usage, with an open task: /cancel <reason>");
    report(context, cancel(flow.workspace, task.meta.id, text));
  }],
  ["/reopen", async (context, { argument, text }) => {
    const { flow } = context;
    if (!argument) return flow.ui.print("Usage: /reopen <id>");
    const why = text.split(/\s+/).slice(1).join(" ") || (await flow.ui.input("Why reopen it?"))?.trim();
    if (!why) return;
    report(context, reopen(flow.workspace, argument, why));
    activate(flow.workspace, argument);
  }],
  ["/reject", async ({ flow, task }, { text }) => {
    if (task?.meta.status !== "verify" || !text) return flow.ui.print("Usage, with a task in verify: /reject <reason>");
    if (await reject(flow, task.meta.id, text)) await advance(flow);
  }],
  // Brings back a menu that was dismissed.
  ["/approve", ({ flow }) => advance(flow)],
]);

/** `input` is a trimmed line starting with "/". */
export async function runCommand(input: string, context: CommandContext): Promise<Outcome> {
  const [name = "", argument] = input.split(/\s+/);
  const command = COMMANDS.get(name);
  if (!command) return context.flow.ui.print(`Unknown command: ${name}`);
  return command(context, { argument, text: input.slice(name.length).trim() });
}
