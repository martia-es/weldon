import { execFileSync } from "node:child_process";
import { git, succeeds } from "./exec.ts";

export interface PullRequest {
  branch: string;
  /** Branch the work started from, if known. */
  base?: string;
  title: string;
  body: string;
}

/** The remote to publish to, preferring origin. Undefined when there is none. */
export function remoteOf(root: string): string | undefined {
  const remotes = git(root, "remote").split("\n").filter(Boolean);
  return remotes.includes("origin") ? "origin" : remotes[0];
}

/** Pushes the branch and opens its pull request with `gh`. Returns the URL. */
export function openPullRequest(
  root: string,
  remote: string,
  { branch, base, title, body }: PullRequest,
): string {
  // Hooks could run code the agent wrote, outside the sandbox. The checks already ran.
  git(root, "push", "--no-verify", "-u", remote, branch);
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
