import type { Task } from "../../../domain/task/task.ts";
import type { ToolDefinition } from "../../../ports/language-model.ts";
import { activeTask, type Workspace } from "../../workflow/workspace.ts";
import { edit } from "./files/edit-file.ts";
import { listFiles } from "./files/list-files.ts";
import { readFile } from "./files/read-file.ts";
import { searchText } from "./files/search-files.ts";
import { commit } from "./git/commit-task-changes.ts";
import { shell } from "./processes/run-command.ts";
import { answerQuestion } from "./tasks/answer-question.ts";
import { askQuestion } from "./tasks/ask-question.ts";
import { blockTask } from "./tasks/block-task.ts";
import { cancelTaskTool } from "./tasks/cancel-task.ts";
import { createTask } from "./tasks/create-task.ts";
import { listTasks } from "./tasks/list-tasks.ts";
import { reopenTaskTool } from "./tasks/reopen-task.ts";
import { requestTransition } from "./tasks/request-transition.ts";
import { unblockTask } from "./tasks/unblock-task.ts";
import { updateTask } from "./tasks/update-task.ts";
import type { Tool } from "./tool.ts";

const TOOLS: Tool[] = [
  readFile,
  listFiles,
  searchText,
  createTask,
  updateTask,
  askQuestion,
  answerQuestion,
  requestTransition,
  listTasks,
  blockTask,
  unblockTask,
  cancelTaskTool,
  reopenTaskTool,
  edit,
  shell,
  commit,
];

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
