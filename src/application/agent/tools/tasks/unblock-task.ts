import { activateIfFree, unblock } from "../../../workflow/task-lifecycle.ts";
import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const unblockTask: Tool = {
  definition: defineTool("unblock_task", "Unblock a task, only once what blocked it is resolved.", {
    id: stringType,
  }),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const id = requiredString(args, "id");
    const result = unblock(workspace, id);
    activateIfFree(workspace, id);
    return result;
  },
};
