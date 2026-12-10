import { git, succeeds } from "./exec.ts";

/** Reuses an existing branch when rebuilding a missing worktree. */
export function createGitWorktree(root: string, tree: string, branch: string): void {
  git(root, "worktree", "prune");
  const exists = succeeds(root, "rev-parse", "--verify", `refs/heads/${branch}`);
  git(root, "worktree", "add", ...(exists ? [tree, branch] : ["-b", branch, tree, "HEAD"]));
}
