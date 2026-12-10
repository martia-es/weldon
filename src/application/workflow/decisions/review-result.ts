import { criteria, type Task } from "../../../domain/task/task.ts";
import { acceptResult, type CheckResult, rejectResult, taskDiff } from "../task-review.ts";
import type { TaskDecisionDependencies } from "./decision-context.ts";

export async function reviewResult(dependencies: TaskDecisionDependencies, task: Task): Promise<boolean> {
  const { id } = task.meta;
  dependencies.ui.print("\nRunning checks...");
  const checks = await dependencies.runChecks(id);
  for (const check of checks)
    dependencies.ui.print(`${check.passed ? "✔" : "✘"} ${check.check}: ${check.command}`);
  const failed = checks.filter((check) => !check.passed);
  return failed.length > 0 ? offerFix(dependencies, id, failed) : acceptOrReject(dependencies, id);
}

async function offerFix(
  { workspace, ui, sendToAgent }: TaskDecisionDependencies,
  id: string,
  failed: CheckResult[],
): Promise<boolean> {
  const report = failed.map((check) => `${check.check} failed:\n${check.output.slice(-2000)}`).join("\n");
  ui.print(report);
  const choice = await ui.choose("Checks failed. What now?", [
    { value: "fix", label: "Ask the agent to fix it" },
    { value: "later", label: "Decide later" },
  ]);
  if (choice !== "fix") return false;
  rejectResult(workspace, id, `checks failed: ${failed.map((check) => check.check).join(", ")}`);
  return sendToAgent(`[Weldon] ${id} is in_progress again.\n${report}\nFix it, commit and request verify.`);
}

async function acceptOrReject(dependencies: TaskDecisionDependencies, id: string): Promise<boolean> {
  const { workspace, ui, isolation } = dependencies;
  if (Object.keys(workspace.methodology.checks).length === 0) {
    ui.print("Warning: no checks are configured, so nothing was executed. Add them with `weldon init`.");
  }
  const task = workspace.registry.load(id);
  const shortDiff = taskDiff(workspace, task);
  const fullDiff = taskDiff(workspace, task, Infinity);
  const showDiff = (diff: string) => (ui.diff ? ui.diff(diff) : ui.print(diff));
  showDiff(shortDiff);
  ui.print(
    `Acceptance criteria:\n${criteria(task.body)
      .map((criterion) => `  - ${criterion.text}`)
      .join("\n")}`,
  );

  let choice: string | undefined;
  do {
    choice = await ui.choose("Accepting confirms every criterion above is met.", [
      {
        value: "accept",
        label: isolation && task.meta.branch ? isolation.deliveryLabel : "Accept",
        hint: "mark the task as done",
      },
      { value: "reject", label: "Reject", hint: "say what is wrong and the agent fixes it" },
      ...(shortDiff === fullDiff
        ? []
        : [{ value: "full", label: "Show all the changes", hint: "part of them is hidden" }]),
      { value: "later", label: "Decide later" },
    ]);
    if (choice === "full") showDiff(fullDiff);
  } while (choice === "full");

  if (choice === "accept") acceptAndDeliver(dependencies, id);
  if (choice !== "reject") return false;
  const reason = await ui.input("What is wrong?");
  return reason ? rejectAndAskForFix(dependencies, id, reason) : false;
}

function acceptAndDeliver(
  { workspace, ui, userName, isolation }: TaskDecisionDependencies,
  id: string,
): void {
  const result = acceptResult(workspace, id, userName);
  ui.print(result.ok ? `${id} is done.` : `Not done: ${result.reasons.join("; ")}`);
  if (!result.ok) return;
  const delivered = isolation?.deliver(id);
  if (delivered) ui.print(delivered);
  // The session is free to work on another task.
  workspace.activeTaskId = undefined;
}

export async function rejectAndAskForFix(
  { workspace, sendToAgent }: TaskDecisionDependencies,
  id: string,
  reason: string,
): Promise<boolean> {
  rejectResult(workspace, id, reason);
  return sendToAgent(
    `[Weldon] The user rejected the result of ${id}: ${reason}. It is in_progress. Fix it, commit and request verify.`,
  );
}
