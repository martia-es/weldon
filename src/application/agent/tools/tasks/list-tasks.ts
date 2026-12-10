import { alwaysAllowed, defineTool, type Tool } from "../tool.ts";

export const listTasks: Tool = {
  definition: defineTool("list_tasks", "List every task, including done and cancelled ones.", {}),
  isAllowedIn: alwaysAllowed,
  execute({ workspace }) {
    const lines = workspace.registry
      .list(true)
      .map(
        (t) =>
          `${t.meta.id}  ${t.meta.status}${t.meta.blocked ? ` (blocked: ${t.meta.blocked.reason}; until: ${t.meta.blocked.unblock_when})` : ""}  ${t.meta.title}`,
      );
    return lines.join("\n") || "There are no tasks";
  },
};
