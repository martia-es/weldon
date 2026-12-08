// The conversation: read a line, run it as a command or send it to the agent.
import { styleText } from "node:util";
import { activeTask } from "../../core/workspace.ts";
import { pickCommand } from "./commands/picker.ts";
import { runCommand, type CommandContext } from "./commands/slash.ts";
import { advance } from "../../application/flow.ts";
import { nextStep, placeholder } from "./guide.ts";
import { boxedQuestion } from "./ui/input-box.ts";
import type { Terminal } from "./ui/terminal.ts";

export interface ReplDeps extends Pick<CommandContext, "flow" | "session"> {
  terminal: Terminal;
  /** Steps since the last message the user wrote. */
  log: string[];
}

export async function repl({ flow, session, terminal, log }: ReplDeps): Promise<void> {
  const { workspace } = flow;
  const details = () => log.join("\n") || "Nothing to expand yet.";
  let shown = "";
  for (;;) {
    const task = activeTask(workspace);
    // Only when it changes, so it does not repeat after every reply.
    const hint = nextStep(task, workspace.methodology, workspace.registry.list().length);
    if (hint !== shown) console.log(`\n${styleText("cyan", "Next:")} ${(shown = hint)}`);
    const status = `${task ? `${task.meta.id} · ${task.meta.status}` : "no task"} · /help · Ctrl+C to exit`;
    let input = (await boxedQuestion(terminal.reader, status, placeholder(task), details)).trim();
    if (input === "/" && process.stdin.isTTY) input = await pickCommand(workspace, terminal);
    if (!input) continue;
    try {
      if (input.startsWith("/")) {
        const outcome = await runCommand(input, { flow, session, task, details });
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
