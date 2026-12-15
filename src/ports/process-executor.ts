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

export interface CommandExecutor {
  run(request: RunRequest): Promise<RunResult>;
}

/** The user did not allow a command that could not be isolated. */
export class CommandDeclined extends Error {}
