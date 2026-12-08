// The conversation: read a line, run it as a command or send it to the agent.
import { styleText } from "node:util";
import type { Session } from "../../../application/agent/session.ts";
import { activeTask } from "../../../application/workspace.ts";
import { pickCommand, runCommand, type CommandContext } from "./commands/slash.ts";
import { advance } from "../../../application/flow.ts";
import { nextStep, placeholder, spent } from "./guide.ts";
import { boxedQuestion } from "./ui/input-box.ts";
import type { Terminal } from "./ui/terminal.ts";

export interface ReplDeps extends Pick<CommandContext, "flow" | "model"> {
  session: Session;
  terminal: Terminal;
  /** Steps since the last message the user wrote. */
  log: string[];
}

export async function repl({ flow, session, model, terminal, log }: ReplDeps): Promise<void> {
  const { workspace } = flow;
  const details = () => log.join("\n") || "Nothing to expand yet.";
  let shown = "";
  for (;;) {
    const task = activeTask(workspace);
    // Only when it changes, so it does not repeat after every reply.
    const hint = nextStep(task, workspace.methodology, workspace.registry.list().length);
    if (hint !== shown) console.log(`\n${styleText("cyan", "Next:")} ${(shown = hint)}`);
    const where = task ? `${task.meta.id} · ${task.meta.status}` : "no task";
    // The provider is left out to fit narrow terminals.
    const status = `${where} · /help · ${model.name.slice(model.name.indexOf("/") + 1)} · ${spent(session.usage())} · Ctrl+C to exit`;
    let input = (await boxedQuestion(terminal.reader, status, placeholder(task), details)).trim();
    if (input === "/" && process.stdin.isTTY) input = await pickCommand(workspace, terminal);
    if (!input) continue;
    try {
      if (input.startsWith("/")) {
        const outcome = await runCommand(input, { flow, session, model, task, details });
        if (outcome === "quit") return;
        if (outcome === "repeat-hint") shown = "";
      } else {
        log.length = 0;
        if (await flow.turn(input)) await advance(flow);
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
  }
}
