import { editFile } from "../../adapters/files/edit-file.ts";
import { gitCommit } from "../../application/commit.ts";
import { bash } from "../../application/shell.ts";
import { allowedFiles } from "../../core/task/task.ts";
import { spec, string, text, type Tool } from "./tool.ts";

const edit: Tool = {
  spec: spec("edit_file", "Replace old_text, which must appear once, with new_text. An empty old_text creates a new file.", { path: string, old_text: string, new_text: string }),
  allowedIn: (status) => status === "in_progress",
  execute({ workspace, task, args }) {
    const { old_text, new_text } = args;
    if (typeof old_text !== "string" || typeof new_text !== "string") throw new Error("old_text and new_text must be strings");
    return editFile(workspace.root, text(args, "path"), old_text, new_text, allowedFiles(task!.body));
  },
};

const shell: Tool = {
  spec: spec("bash", "Run a shell command in the project. It can only write inside the project, and cannot change Git or Weldon state.", { command: string }),
  allowedIn: (status) => status === "in_progress",
  execute({ workspace, args, signal }) {
    return bash(workspace, text(args, "command"), signal);
  },
};

const commit: Tool = {
  spec: spec("git_commit", "Commit the files changed in this session, linked to the active task.", { message: string }),
  allowedIn: (status) => status === "in_progress",
  execute({ workspace, task, args, signal }) {
    return gitCommit(workspace, task!, text(args, "message"), signal);
  },
};

export const IMPLEMENTATION_TOOLS: Tool[] = [edit, shell, commit];
