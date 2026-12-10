import { writeScope } from "../../../../domain/task/task.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const edit: Tool = {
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
