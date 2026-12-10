import { isClosed } from "../../../../domain/task/task.ts";
import { block } from "../../../workflow/task-lifecycle.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const blockTask: Tool = {
  definition: defineTool(
    "block_task",
    "Block the active task when it cannot advance, for example because another task must be done first. Tell the user.",
    { reason: stringType, unblock_when: stringType },
  ),
  isAllowedIn: (status) => status !== undefined && status !== "backlog" && !isClosed(status),
  execute({ workspace, task, args }) {
    return block(
      workspace,
      task!.meta.id,
      requiredString(args, "reason"),
      requiredString(args, "unblock_when"),
    );
  },
};
