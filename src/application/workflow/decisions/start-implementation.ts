import type { Task } from "../../../domain/task/task.ts";
import { transition } from "../../../domain/workflow/transitions.ts";
import type { TaskDecisionDependencies } from "./decision-context.ts";

export async function offerImplementation(
  dependencies: TaskDecisionDependencies,
  task: Task,
): Promise<boolean> {
  const { id } = task.meta;
  const choice = await dependencies.ui.choose(`${id} is approved. Build it now?`, [
    { value: "build", label: "Build" },
    { value: "later", label: "Not now" },
  ]);
  return choice === "build" && startImplementation(dependencies, id);
}

export async function startImplementation(
  { workspace, sendToAgent, isolation, ui }: TaskDecisionDependencies,
  id: string,
): Promise<boolean> {
  // Before moving the task, so a failure leaves it ready to retry.
  if (isolation) ui.print(await isolation.createWorktree(id));
  const started = transition(workspace.registry.load(id), "in_progress", {
    methodology: workspace.methodology,
  });
  if (!started.ok) throw new Error(started.reasons.join("; "));
  workspace.registry.save(started.task);
  return sendToAgent(
    `[Weldon] The user approved ${id} and it is in_progress. Implement it now, run the tests, commit and request verify.`,
  );
}
