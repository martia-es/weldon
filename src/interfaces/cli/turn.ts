// One exchange with the agent, as shown in the terminal.
import { runTurn, type RunOptions } from "../../agent/loop.ts";
import { openQuestions } from "../../core/task/task.ts";
import { activeTask } from "../../core/workspace.ts";
import { reply } from "./ui/render.ts";
import { readyToApprove } from "../../application/flow.ts";

/** `log` collects the intermediate steps, to expand them later. */
export async function showTurn(message: string, options: Pick<RunOptions, "provider" | "workspace" | "session" | "signal">, log: string[]): Promise<void> {
  const { workspace } = options;
  const answer = reply(log);
  let show = true;
  try {
    await runTurn(message, { ...options, onText: answer.text, onTool: answer.tool });
    const task = activeTask(workspace);
    // The menus that follow say the same as the model's questions or recap.
    const asking = task?.meta.status === "definition" && process.stdin.isTTY && openQuestions(task.body).length > 0;
    show = !(asking || (answer.wroteTask && task?.meta.status === "definition" && readyToApprove(task, workspace.methodology)));
  } finally {
    answer.finish(show);
  }
}
