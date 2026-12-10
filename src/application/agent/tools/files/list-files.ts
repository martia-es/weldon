import { alwaysAllowed, defineTool, type Tool } from "../tool.ts";

export const listFiles: Tool = {
  definition: defineTool("list_files", "List the project files. Use it before searching or reading.", {}),
  isAllowedIn: alwaysAllowed,
  execute({ workspace }) {
    const files = workspace.files.list(workspace.root).sort();
    const more = files.length > 500 ? `\n(${files.length - 500} more)` : "";
    return files.slice(0, 500).join("\n") + more || "The project has no files";
  },
};
