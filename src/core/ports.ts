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
  /** Only committing may change Git state. */
  allowGit?: boolean;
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
  head(root: string): string | undefined;
  /** Top folder of the repository holding `root`. */
  top(root: string): string;
  /** Files with uncommitted changes, relative to the top folder. Empty outside a repository. */
  dirtyFiles(root: string): string[];
  /** Where a file given from `top` sits, seen from `root`. */
  pathFrom(root: string, top: string, file: string): string;
  /** Stages and commits only these files. */
  commit(top: string, files: string[], message: string, signal?: AbortSignal): Promise<RunResult>;
  /** One commit with its patch. */
  show(root: string, hash: string): string;
}

export interface Isolation {
  /** Points the workspace at the worktree of the active task, or back at the project. */
  sync(): void;
  /** Creates the worktree of a task that is about to be built. */
  isolate(id: string, signal?: AbortSignal): Promise<string>;
  deliveryLabel: string;
  /** Publishes the branch and removes the worktree. Returns what happened. */
  deliver(id: string): string;
}
