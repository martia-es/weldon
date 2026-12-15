import { spawn } from "node:child_process";
import { CommandDeclined, type CommandExecutor, type RunResult } from "../../../ports/process-executor.ts";
import { hasSandbox, sandboxCommand } from "./sandbox-profile.ts";

/** Under the OS sandbox where there is one; elsewhere only with the user's permission. */
export function sandboxedRunner(confirm?: (question: string) => Promise<boolean>): CommandExecutor {
  return {
    async run({ argv, cwd, signal, timeoutMs, allowGit, allowNetwork, readOnly, question, action }) {
      if (hasSandbox()) argv = sandboxCommand(cwd, argv, { allowGit, allowNetwork, readOnly });
      else if (!(await confirm?.(question)))
        throw new CommandDeclined(`The user did not allow the ${action}`);
      return run(argv, cwd, signal, timeoutMs);
    },
  };
}

/** Credentials are not passed to commands the model writes. */
export function commandEnv(env = process.env): NodeJS.ProcessEnv {
  // NODE_TEST_CONTEXT would make a nested `node --test` exit 0 even when tests fail.
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|OTLP.*HEADERS|^NODE_TEST_CONTEXT$/i.test(name),
    ),
  );
}

const OUTPUT_LIMIT = 30_000;

export function run(
  argv: string[],
  cwd: string,
  signal?: AbortSignal,
  timeoutMs = 120_000,
): Promise<RunResult> {
  return new Promise((done, fail) => {
    // Own process group, so background children are killed with the command.
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd,
      env: commandEnv(),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let stopped = "";
    let truncated = false;
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.length <= OUTPUT_LIMIT) return;
      truncated = true;
      output = output.slice(-OUTPUT_LIMIT);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const kill = (reason = "") => {
      stopped ||= reason;
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => kill("Timed out"), timeoutMs);
    const abort = () => kill("Cancelled by the user");
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.on("exit", () => kill());
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      // Said first, so the model does not take the end for the whole.
      if (truncated) output = `[Truncated: only the last ${OUTPUT_LIMIT} characters are shown]\n${output}`;
      done({ code: stopped ? 1 : (code ?? 1), output: stopped ? `${output}\n${stopped}` : output });
    });
  });
}
