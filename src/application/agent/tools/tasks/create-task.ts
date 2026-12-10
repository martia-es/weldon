import { TASK_TYPES, type TaskType } from "../../../../domain/task/task.ts";
import { activateIfFree } from "../../../workflow/task-lifecycle.ts";
import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const createTask: Tool = {
  definition: defineTool("create_task", "Capture a need as a new task in backlog.", {
    title: stringType,
    type: { type: "string", enum: [...TASK_TYPES] },
  }),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const type = requiredString(args, "type") as TaskType;
    if (!TASK_TYPES.includes(type)) throw new Error(`Unknown task type: ${type}`);
    const created = workspace.registry.create(requiredString(args, "title"), type);
    const active = activateIfFree(workspace, created.meta.id);
    return `Created ${created.meta.id}${active ? " (now active)" : ""}`;
  },
};
