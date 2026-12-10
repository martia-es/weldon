import type { RunRequest, RunResult } from "../commands/command-executor.ts";

export interface GitRepository {
  headCommit(root: string): string | undefined;
  /** Top folder of the repository holding `root`. */
  topFolder(root: string): string;
  /** Files with uncommitted changes, relative to the top folder. Empty outside a repository. */
  uncommittedFiles(root: string): string[];
  /** Identifies the content of each file given from the top folder. Unreadable ones are left out. */
  contentHashes(root: string, files: string[]): Record<string, string>;
  /** Where a file given from `top` sits, seen from `root`. */
  relativeToRoot(root: string, top: string, file: string): string;
  /** Stages and commits only these files. */
  commit(
    top: string,
    files: string[],
    message: string,
    options?: Pick<RunRequest, "signal" | "allowNetwork">,
  ): Promise<RunResult>;
  /** One commit with its patch. */
  commitPatch(root: string, hash: string): string;
}
