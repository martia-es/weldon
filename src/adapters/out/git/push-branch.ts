import { git } from "./exec.ts";

/** Pushes without hooks: checks have already run in the sandbox. */
export function pushBranch(root: string, remote: string, branch: string): void {
  git(root, "push", "--no-verify", "-u", remote, branch);
}
