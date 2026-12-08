import type { CommandRunner } from "../../core/ports.ts";
import { hasSandbox, run, sandboxCommand } from "./sandbox.ts";

/** Under the OS sandbox where there is one; elsewhere only with the user's permission. */
export function sandboxRunner(confirm?: (question: string) => Promise<boolean>): CommandRunner {
  return {
    async run({ argv, cwd, signal, timeoutMs, allowGit, question, action }) {
      if (hasSandbox()) argv = sandboxCommand(cwd, argv, { allowGit });
      else if (!(await confirm?.(question))) throw new Error(`The user did not allow the ${action}`);
      return run(argv, cwd, signal, timeoutMs);
    },
  };
}
