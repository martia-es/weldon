import { writeScope } from "../../../../domain/task/task.ts";
import { bash } from "../../../process-execution/run-agent-process.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const shell: Tool = {
  definition: defineTool(
    "bash",
    "Run a shell command in the project. It can only write inside the project, and cannot change Git or Weldon state. It only has network access to localhost unless the user allowed more; if it needs more, tell the user.",
    { command: stringType },
  ),
  isAllowedIn: (status) => status === "in_progress",
  execute({ workspace, task, args, signal }) {
    const readOnly = writeScope(task!)?.length === 0;
    return bash(workspace, requiredString(args, "command"), signal, readOnly);
  },
};
