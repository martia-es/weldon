import { git } from "./exec.ts";

/** The remote to publish to, preferring origin. Undefined when there is none. */
export function remoteOf(root: string): string | undefined {
  const remotes = git(root, "remote").split("\n").filter(Boolean);
  return remotes.includes("origin") ? "origin" : remotes[0];
}
