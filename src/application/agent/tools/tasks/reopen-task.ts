import { activateIfFree, reopen } from "../../../workflow/task-lifecycle.ts";
import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const reopenTaskTool: Tool = {
  definition: defineTool(
    "reopen_task",
    "Reopen a done or cancelled task. It returns to definition and needs the user's approval again.",
    { id: stringType, reason: stringType },
  ),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const id = requiredString(args, "id");
    const result = reopen(workspace, id, requiredString(args, "reason"));
    return `${result}${activateIfFree(workspace, id) ? " (now active)" : ""}`;
  },
};
