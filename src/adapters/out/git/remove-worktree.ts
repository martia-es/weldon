import { git } from "./exec.ts";

/** Caller must first check for uncommitted changes. */
export function removeGitWorktree(root: string, tree: string): void {
  git(root, "worktree", "remove", "--force", tree);
}
