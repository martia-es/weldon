import type { Task } from "../../../domain/task/task.ts";
import type { ToolDefinition } from "../../../ports/model.ts";
import { activeTask, type Workspace } from "../../workflow/workspace.ts";
import { IMPLEMENTATION_TOOLS } from "./implementation.ts";
import { READ_TOOLS } from "./read.ts";
import { TASK_TOOLS } from "./task.ts";
import type { Tool } from "./tool.ts";

const TOOLS: Tool[] = [...READ_TOOLS, ...TASK_TOOLS, ...IMPLEMENTATION_TOOLS];

function allowedTools(task: Task | undefined): Tool[] {
  const status = task && !task.meta.blocked ? task.meta.status : undefined;
  return TOOLS.filter((tool) => tool.isAllowedIn(status));
}

export function allowedToolDefinitions(task: Task | undefined): ToolDefinition[] {
  return allowedTools(task).map((tool) => tool.definition);
}

export async function runTool(
  workspace: Workspace,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<string> {
  const task = activeTask(workspace);
  const tool = allowedTools(task).find((candidate) => candidate.definition.name === name);
  if (!tool) {
    throw new Error(
      `Tool "${name}" is not allowed ${task ? `while the task is ${task.meta.blocked ? "blocked" : task.meta.status}` : "without an active task"}`,
    );
  }
  return tool.execute({ workspace, task, args, signal });
}
