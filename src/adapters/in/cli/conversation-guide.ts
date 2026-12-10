// Tells the user what is expected from them. Plain text: the model never sees it.

import { isDefinitionReadyToApprove } from "../../../application/workflow/decisions/approve-definition.ts";
import { openQuestions, type Task } from "../../../domain/task/task.ts";
import type { Methodology } from "../../../domain/workflow/methodology.ts";
import { approveDefinition } from "../../../domain/workflow/transitions.ts";

/** How the work goes, at the top of /help. */
export const INTRO = `
How Weldon works: you describe a change, agree on what "done" means, and only then it writes code.

  1. Describe   Say what you need in your own words, and answer its questions.
  2. Approve    When the definition is ready a menu appears: approve it and the agent builds it.
  3. Accept     Weldon runs the checks, shows the diff, and you accept or reject.

If you dismissed a menu, /approve brings it back.`;

/** Short example shown inside the empty input box. */
export function placeholder(task: Task | undefined): string {
  const examples = {
    backlog: "define it",
    definition: "Answer, or say what to change",
    todo: "/approve to build",
    in_progress: "continue",
    verify: "/approve to review",
    done: "Describe the next thing you need",
    cancelled: "Describe the next thing you need",
  };
  return task ? examples[task.meta.status] : 'Try "reject empty passwords in the login form"';
}

/** What the user can do now, given the active task. */
export function nextStep(task: Task | undefined, methodology: Methodology, openTasks = 0): string {
  if (!task) {
    const resume =
      openTasks > 0 ? ` Or resume one of your ${openTasks} open tasks: /board, then /task <id>.` : "";
    return `Describe what you want to build or fix, e.g. "the login form should reject empty passwords".${resume}`;
  }
  if (task.meta.blocked)
    return `This task is blocked: ${task.meta.blocked.reason}. Once ${task.meta.blocked.unblock_when}, type /unblock.`;
  switch (task.meta.status) {
    case "backlog":
      return 'The need is captured. Type "define it" to work out the details together.';
    case "definition": {
      const open = openQuestions(task.body);
      if (open.length > 0)
        return `${open.length} open question${open.length === 1 ? "" : "s"}. Type /approve to answer from a menu, or just write your answer.`;
      if (isDefinitionReadyToApprove(task, methodology))
        return "The definition is ready. Say what to change, or /approve to see the menu again.";
      const { result } = approveDefinition(task, "preview", { methodology });
      return `The definition is incomplete (${result.ok ? "" : result.reasons.join("; ")}). Ask the agent to complete it.`;
    }
    case "todo":
      return "Approved but not started. Type /approve to build it.";
    case "in_progress":
      return 'Work in progress. Type "continue", or tell the agent what to change.';
    case "verify":
      return "Waiting for your review. Type /approve to run the checks and accept or reject.";
    case "done":
      return "This task is done. Describe the next thing you need.";
    case "cancelled":
      return `This task is cancelled. /reopen ${task.meta.id} brings it back.`;
  }
}

/** Tokens and estimated cost, for the status line. */
export function spent({ tokens, cost }: { tokens: number; cost: number }): string {
  const count = tokens < 1_000 ? `${tokens}` : `${(tokens / 1_000).toFixed(1)}k`;
  return `${count} tokens · $${cost.toFixed(cost && cost < 1 ? 3 : 2)}`;
}
