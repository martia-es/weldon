import { STATUSES, type Status } from "../../../../domain/task/task.ts";
import { transition } from "../../../../domain/workflow/transitions.ts";
import { attr } from "../../../../ports/telemetry.ts";
import { currentCommit } from "../../../workflow/workspace.ts";
import { alwaysAllowed, defineTool, requiredString, type Tool } from "../tool.ts";

export const requestTransition: Tool = {
  definition: defineTool("request_transition", "Move the active task to another state.", {
    to: { type: "string", enum: STATUSES.filter((s) => s !== "cancelled") },
  }),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, task, args }) {
    if (!task) throw new Error("There is no active task");
    if (workspace.worktrees && task.meta.status === "todo" && args.to === "in_progress") {
      throw new Error("Only the user starts building, from the menu (/approve)");
    }
    const result = transition(task, requiredString(args, "to") as Status, {
      methodology: workspace.methodology,
      revision: currentCommit(workspace),
    });
    if (!result.ok) {
      workspace.telemetry?.start(
        "task",
        "task transition refused",
      )({
        failed: true,
        attributes: {
          [attr.taskId]: task.meta.id,
          [attr.transitionFrom]: task.meta.status,
          [attr.transitionTo]: String(args.to),
          [attr.transitionUnmet]: result.reasons,
        },
      });
      throw new Error(result.reasons.join("; "));
    }
    workspace.registry.save(result.task);
    return `${task.meta.id} is now ${result.task.meta.status}`;
  },
};
