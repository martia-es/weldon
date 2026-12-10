// After the agent stops, offer the human decisions associated with the active task's state.
import type { Status } from "../../domain/task/task.ts";
import { offerDefinitionDecision } from "./decisions/approve-definition.ts";
import type { Decision, TaskDecisionDependencies } from "./decisions/decision-context.ts";
import { reviewResult } from "./decisions/review-result.ts";
import { offerImplementation } from "./decisions/start-implementation.ts";
import { activeTask } from "./workspace.ts";

/** The states that wait for the human. */
const DECISION_BY_STATUS: Partial<Record<Status, Decision>> = {
  definition: offerDefinitionDecision,
  todo: offerImplementation,
  verify: reviewResult,
};

/** Offers one decision after another, until none is left or the user prefers to keep talking. */
export async function offerNextDecisions(dependencies: TaskDecisionDependencies): Promise<void> {
  while (await offerDecision(dependencies));
}

/** False when there is nothing to decide, or the user prefers to keep talking. */
async function offerDecision(dependencies: TaskDecisionDependencies): Promise<boolean> {
  dependencies.isolation?.switchToActiveTaskFolder();
  const task = activeTask(dependencies.workspace);
  if (!task || task.meta.blocked) return false;
  return (await DECISION_BY_STATUS[task.meta.status]?.(dependencies, task)) ?? false;
}
