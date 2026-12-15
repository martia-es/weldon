// Docker or Podman, through their command line. Both accept the same commands.
import { spawnSync } from "node:child_process";

export interface CallResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Engine {
  cmd: string;
  /** Runs one engine command and waits for it. */
  call(args: string[], input?: string): CallResult;
}

export function engineNamed(cmd: string): Engine {
  return {
    cmd,
    call(args, input) {
      const result = spawnSync(cmd, args, {
        input,
        encoding: "utf8",
        maxBuffer: 100 * 1024 * 1024,
        timeout: 600_000,
      });
      return {
        code: result.status ?? 1,
        stdout: result.stdout ?? "",
        stderr: result.stderr || result.error?.message || "",
      };
    },
  };
}

/** The first engine that answers, so one that is installed but stopped does not count. */
export function findEngine(): Engine | undefined {
  for (const cmd of ["docker", "podman"]) {
    if (spawnSync(cmd, ["info"], { stdio: "ignore", timeout: 15_000 }).status === 0) return engineNamed(cmd);
  }
  return undefined;
}

/** The output of a call that must work. */
export function succeed(result: CallResult, what: string): string {
  if (result.code !== 0)
    throw new Error(`${what} failed: ${(result.stderr || result.stdout).trim().slice(-600)}`);
  return result.stdout.trim();
}
