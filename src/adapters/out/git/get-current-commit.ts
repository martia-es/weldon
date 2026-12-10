import { gitCommand } from "./git-command.ts";
export function getCurrentCommit(root: string): string | undefined {
  try {
    return gitCommand(root, "rev-parse", "HEAD").trim();
  } catch {
    return undefined;
  }
}
