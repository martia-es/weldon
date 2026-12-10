import type { CommandExecutor } from "../../../application/commands/command-executor.ts";
import { run } from "./run-process.ts";
import { hasSandbox, sandboxCommand } from "./sandbox.ts";

/** Under the OS sandbox where there is one; elsewhere only with the user's permission. */
export function sandboxRunner(confirm?: (question: string) => Promise<boolean>): CommandExecutor {
  return {
    async run({ argv, cwd, signal, timeoutMs, allowGit, allowNetwork, readOnly, question, action }) {
      if (hasSandbox()) argv = sandboxCommand(cwd, argv, { allowGit, allowNetwork, readOnly });
      else if (!(await confirm?.(question))) throw new Error(`The user did not allow the ${action}`);
      return run(argv, cwd, signal, timeoutMs);
    },
  };
}
