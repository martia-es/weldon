import type { Task } from "../../../domain/task/task.ts";
import type { Isolation } from "../../git/task-worktrees.ts";
import type { TaskDecisionUI } from "../../user-interface/task-decision-ui.ts";
import type { CheckResult } from "../task-review.ts";
import type { Workspace } from "../workspace.ts";

export interface TaskDecisionDependencies {
  workspace: Workspace;
  ui: TaskDecisionUI;
  userName: string;
  /** Sends a message to the agent. False when the user stopped the reply. */
  sendToAgent(message: string): Promise<boolean>;
  runChecks(id: string): Promise<CheckResult[]>;
  /** Present when tasks are built in their own worktree. */
  isolation?: Isolation;
}

/** One decision of the human. True when the agent worked afterwards, so there may be another. */
export type Decision = (dependencies: TaskDecisionDependencies, task: Task) => Promise<boolean>;
