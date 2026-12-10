import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const searchText: Tool = {
  definition: defineTool(
    "search",
    "Find lines matching a regular expression (POSIX extended, as in grep -E) in project files. Combine alternatives with | to search once.",
    { pattern: stringType },
  ),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    return (
      workspace.files.search(workspace.root, requiredString(args, "pattern"), 50).join("\n") || "No matches"
    );
  },
};
