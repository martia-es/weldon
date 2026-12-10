import { commitSessionChanges } from "../../../git/commit-task-changes.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const commit: Tool = {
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
