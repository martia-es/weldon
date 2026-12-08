// One exchange with the agent, as shown in the terminal.
import { runTurn, type RunOptions } from "../../../application/agent/loop.ts";
import { reply } from "./ui/render.ts";

/** `log` collects the intermediate steps, to expand them later. */
export async function showTurn(message: string, options: Pick<RunOptions, "provider" | "workspace" | "session" | "signal">, log: string[]): Promise<void> {
  const answer = reply(log);
  try {
    await runTurn(message, { ...options, onText: answer.text, onTool: answer.tool, onToolStart: answer.toolStart });
  } finally {
    answer.finish();
  }
}
