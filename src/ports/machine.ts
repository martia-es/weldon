// Ports: what Weldon needs from the machine it runs on.
export interface RunResult {
  code: number;
  output: string;
}

export interface RunRequest {
  argv: string[];
  cwd: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** The project cannot be written, only temporary and cache folders. */
  readOnly?: boolean;
  /** Only committing may change Git state. */
  allowGit?: boolean;
  /** Without it an isolated command only reaches this machine. Never taken from the model. */
  allowNetwork?: boolean;
  /** Asked to the user where the command cannot be isolated. */
  question: string;
  /** What it is, for the error when the user says no. */
  action: "command" | "check" | "setup" | "commit";
}

/** Runs commands the harness cannot trust. */
export interface CommandRunner {
  run(request: RunRequest): Promise<RunResult>;
}

export interface Repository {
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

/** The project's own files, as the agent may see and change them. Paths are relative to `root`. */
export interface ProjectFiles {
  /** Throws for anything outside the project or holding secrets. */
  read(root: string, path: string): string;
  list(root: string): string[];
  /** Lines matching an extended regular expression, as "path:line: content". */
  search(root: string, pattern: string, limit: number): string[];
  /** Replaces `oldText`, or creates the file when it is empty. Only within `allowed`. */
  edit(root: string, path: string, oldText: string, newText: string, allowed: string[] | undefined): string;
}

/** The machine Weldon runs on. */
export interface Machine {
  runner: CommandRunner;
  repository: Repository;
  files: ProjectFiles;
}

export interface Isolation {
  /** Points the workspace at the worktree of the active task, or back at the project. */
  switchToActiveTaskFolder(): void;
  /** Creates the worktree of a task that is about to be built. */
  createWorktree(id: string, signal?: AbortSignal): Promise<string>;
  deliveryLabel: string;
  /** Publishes the branch and removes the worktree. Returns what happened. */
  deliver(id: string): string;
}

/** Present when tasks are built in their own worktree, so only the harness may start them. */
export interface Worktrees {
  /** Points `root` at the active task's worktree. */
  switchToActiveTaskFolder(): void;
  /** Removes the worktree of a task that will not be built, unless it has pending work. */
  removeWorktree(id: string): string;
}
