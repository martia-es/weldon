import { writeScope } from "../../../domain/task/task.ts";
import { commitSessionChanges } from "../../git/commit.ts";
import { bash } from "../../runtime/shell.ts";
import { defineTool, requiredString, stringType, type Tool } from "./tool.ts";

const edit: Tool = {
  definition: defineTool(
    "edit_file",
    "Replace old_text, which must appear once, with new_text. An empty old_text creates a new file.",
    { path: stringType, old_text: stringType, new_text: stringType },
  ),
  isAllowedIn: (status) => status === "in_progress",
  execute({ workspace, task, args }) {
    const { old_text, new_text } = args;
    if (typeof old_text !== "string" || typeof new_text !== "string")
      throw new Error("old_text and new_text must be strings");
    return workspace.files.edit(
      workspace.root,
      requiredString(args, "path"),
      old_text,
      new_text,
      writeScope(task!),
    );
  },
};

const shell: Tool = {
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

const commit: Tool = {
  definition: defineTool(
    "git_commit",
    "Commit the files changed in this session, linked to the active task.",
    { message: stringType },
  ),
  isAllowedIn: (status) => status === "in_progress",
  execute({ workspace, task, args, signal }) {
    return commitSessionChanges(workspace, task!, requiredString(args, "message"), signal);
  },
};

export const IMPLEMENTATION_TOOLS: Tool[] = [edit, shell, commit];
