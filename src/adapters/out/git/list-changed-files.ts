import { gitCommand } from "./git-command.ts";
export function listChangedFiles(root: string): string[] {
  try {
    return gitCommand(root, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all")
      .split("\0")
      .filter(Boolean)
      .map((entry) => entry.slice(3));
  } catch {
    return [];
  }
}
