// The conversation: read a line, run it as a command or send it to the agent.
import { styleText } from "node:util";
import type { Session } from "../../../application/agent/session.ts";
import { offerNextDecisions } from "../../../application/workflow/flow.ts";
import { activeTask, type Workspace } from "../../../application/workflow/workspace.ts";
import type { Task } from "../../../domain/task/task.ts";
import { type CommandContext, type Outcome, pickCommand, runCommand } from "./commands/slash.ts";
import { nextStep, placeholder, spent } from "./guide.ts";
import type { Terminal } from "./ui/terminal.ts";

export interface ReplDeps extends Pick<CommandContext, "flow" | "model"> {
  session: Session;
  terminal: Terminal;
  /** Steps since the last message the user wrote. */
  log: string[];
}

export async function repl(dependencies: ReplDeps): Promise<void> {
  const { flow, model, terminal, session, log } = dependencies;
  const { workspace } = flow;
  const details = () => log.join("\n") || "Nothing to expand yet.";
  let shownHint = "";

  for (;;) {
    const task = activeTask(workspace);
    shownHint = showNextStep(workspace, task, shownHint);

    const status = statusLine(task, model.name, session);
    let input = (await terminal.ask({ status, placeholder: placeholder(task), expand: details })).trim();
    if (input === "/" && process.stdin.isTTY) input = await pickCommand(workspace, terminal);
    if (!input) continue;

    try {
      const outcome = await handleInput(input, dependencies, task, details);
      if (outcome === "quit") return;
      if (outcome === "repeat-hint") shownHint = "";
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
  }
}

/** Printed only when it changes, so it does not repeat after every reply. Returns the current one. */
function showNextStep({ methodology, registry }: Workspace, task: Task | undefined, shown: string): string {
  const hint = nextStep(task, methodology, registry.list().length);
  if (hint !== shown) console.log(`\n${styleText("cyan", "Next:")} ${hint}`);
  return hint;
}

function statusLine(task: Task | undefined, modelName: string, session: Session): string {
  const where = task ? `${task.meta.id} · ${task.meta.status}` : "no task";
  // The provider is left out to fit narrow terminals.
  const shortModelName = modelName.slice(modelName.indexOf("/") + 1);
  return `${where} · /help · ${shortModelName} · ${spent(session.totalUsage())} · Ctrl+C to exit`;
}

/** A line starting with "/" is a command; anything else is a message for the agent. */
async function handleInput(
  input: string,
  { flow, session, model, log }: ReplDeps,
  task: Task | undefined,
  details: () => string,
): Promise<Outcome> {
  if (input.startsWith("/")) return runCommand(input, { flow, session, model, task, details });
  log.length = 0;
  if (await flow.sendToAgent(input)) await offerNextDecisions(flow);
}
