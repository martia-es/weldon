import type { ToolSpec } from "../../../ports/model.ts";
import type { Task } from "../../../domain/task/task.ts";
import { activeTask, type Workspace } from "../../workspace.ts";
import { IMPLEMENTATION_TOOLS } from "./implementation.ts";
import { READ_TOOLS } from "./read.ts";
import { TASK_TOOLS } from "./task.ts";
import type { Tool } from "./tool.ts";

const TOOLS: Tool[] = [...READ_TOOLS, ...TASK_TOOLS, ...IMPLEMENTATION_TOOLS];

function available(task: Task | undefined): Tool[] {
  const status = task && !task.meta.blocked ? task.meta.status : undefined;
  return TOOLS.filter((tool) => tool.allowedIn(status));
}

export function allowedTools(task: Task | undefined): ToolSpec[] {
  return available(task).map((tool) => tool.spec);
}

export async function runTool(workspace: Workspace, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
  const task = activeTask(workspace);
  const tool = available(task).find((candidate) => candidate.spec.name === name);
  if (!tool) {
    throw new Error(`Tool "${name}" is not allowed ${task ? `while the task is ${task.meta.blocked ? "blocked" : task.meta.status}` : "without an active task"}`);
  }
  return tool.execute({ workspace, task, args, signal });
}
