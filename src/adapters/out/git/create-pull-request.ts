import { execFileSync } from "node:child_process";
import { succeeds } from "./exec.ts";
import type { PullRequest } from "./pull-request.ts";

export function createPullRequest(
  root: string,
  remote: string,
  { branch, base, title, body }: PullRequest,
): string {
  const published = base && succeeds(root, "rev-parse", "--verify", `refs/remotes/${remote}/${base}`);
  const args = [
    "pr",
    "create",
    "--head",
    branch,
    ...(published ? ["--base", base] : []),
    "--title",
    title,
    "--body",
    body,
  ];
  return execFileSync("gh", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();
}
