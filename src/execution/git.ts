import { execFileSync } from "node:child_process";

/** Commit checked out in `root`; undefined without a repository or a first commit. */
export function headRevision(root: string): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return undefined;
  }
}
