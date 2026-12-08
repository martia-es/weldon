// Tells the user what is expected from them. Plain text: the model never sees it.
import type { Methodology } from "../../core/workflow/methodology.ts";
import { openQuestions, type Task } from "../../core/task/task.ts";
import { approveDefinition } from "../../core/workflow/transitions.ts";
import { readyToApprove } from "../../application/flow.ts";

export const HELP = `
How Weldon works: you describe a change, agree on what "done" means, and only then it writes code.

  1. Describe   Say what you need in your own words, and answer its questions.
  2. Approve    When the definition is ready a menu appears: approve it and the agent builds it.
  3. Accept     Weldon runs the checks, shows the diff, and you accept or reject.

Type / to pick a command.
Commands: /board (list tasks)  /task <id> (open one)  /help  /quit  Ctrl+C (stop a reply)
          /block <reason>  /unblock [id]  /cancel <reason>  /reopen <id>
Ctrl+O or /details expands the steps the agent took.
If you dismissed a menu, /approve brings it back.`;

/** Commands that make sense now, for the menu that opens with "/". */
export function commands(task: Task | undefined, openTasks: number, closedTasks = 0, blockedTasks = 0): { value: string; label: string }[] {
  const status = task?.meta.status;
  const all: [string, string, boolean][] = [
    ["/approve", "review and decide on the current task", !task?.meta.blocked && (status === "definition" || status === "todo" || status === "verify")],
    ["/reject", "send the result back with a reason", status === "verify"],
    ["/task", "open a task", openTasks > 0],
    ["/block", "stop the current task until something happens", !task?.meta.blocked && !!status && !["backlog", "done", "cancelled"].includes(status)],
    ["/unblock", "resume a blocked task", blockedTasks > 0],
    ["/cancel", "drop the current task", !!status && status !== "done" && status !== "cancelled"],
    ["/reopen", "bring back a done or cancelled task", closedTasks > 0],
    ["/board", "list tasks", true],
    ["/details", "expand the agent's last steps", true],
    ["/help", "how Weldon works", true],
    ["/quit", "exit", true],
  ];
  return all.filter(([, , available]) => available).map(([name, text]) => ({ value: name, label: `${name.padEnd(10)}${text}` }));
}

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
    const resume = openTasks > 0 ? ` Or resume one of your ${openTasks} open tasks: /board, then /task <id>.` : "";
    return `Describe what you want to build or fix, e.g. "the login form should reject empty passwords".${resume}`;
  }
  if (task.meta.blocked) return `This task is blocked: ${task.meta.blocked.reason}. Once ${task.meta.blocked.unblock_when}, type /unblock.`;
  switch (task.meta.status) {
    case "backlog":
      return 'The need is captured. Type "define it" to work out the details together.';
    case "definition": {
      const open = openQuestions(task.body);
      if (open.length > 0) return `${open.length} open question${open.length === 1 ? "" : "s"}. Type /approve to answer from a menu, or just write your answer.`;
      if (readyToApprove(task, methodology)) return "The definition is ready. Say what to change, or /approve to see the menu again.";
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
