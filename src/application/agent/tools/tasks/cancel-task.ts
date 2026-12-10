import { isClosed } from "../../../../domain/task/task.ts";
import { cancel } from "../../../workflow/task-lifecycle.ts";
import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const cancelTaskTool: Tool = {
  definition: defineTool(
    "cancel_task",
    "Cancel a task that should not be done. The user is asked to confirm.",
    { id: stringType, reason: stringType },
  ),
  isAllowedIn: alwaysAllowed,
  async execute({ workspace, args }) {
    const id = requiredString(args, "id");
    const reason = requiredString(args, "reason");
    const { title, status } = workspace.registry.load(id).meta;
    if (isClosed(status)) throw new Error(`Cannot cancel a ${status} task`);
    if (!(await workspace.confirm?.(`Cancel ${id} "${title}"?\nReason: ${reason}`)))
      throw new Error("The user did not allow cancelling it");
    return cancel(workspace, id, reason);
  },
};
