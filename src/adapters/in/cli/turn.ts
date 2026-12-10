// One exchange with the agent, as shown in the terminal.
import { type RunOptions, runTurn } from "../../../application/agent/loop.ts";
import type { FlowUI } from "../../../ports/flow-ui.ts";
import { replyRenderer } from "./ui/render.ts";

/** `log` collects the intermediate steps, to expand them later. */
export async function runAndShowTurn(
  message: string,
  options: Pick<RunOptions, "provider" | "workspace" | "session" | "signal">,
  log: string[],
): Promise<boolean> {
  const answer = replyRenderer(log);
  try {
    return await runTurn(message, {
      ...options,
      onText: answer.text,
      onToolResult: answer.tool,
      onToolStart: answer.toolStart,
    });
  } finally {
    answer.finish();
  }
}

/** Runs `turn`, which is true when it hit the step limit, for as long as the user wants to continue. */
export async function continueWhileStepLimited(
  message: string,
  turn: (message: string) => Promise<boolean>,
  ui: Pick<FlowUI, "choose">,
): Promise<void> {
  while (await turn(message)) {
    const choice = await ui.choose("The agent reached the step limit. Continue?", [
      { value: "continue", label: "Continue" },
      { value: "stop", label: "Stop here" },
    ]);
    if (choice !== "continue") return;
    message = "[Weldon] The user asked you to continue where you stopped.";
  }
}
