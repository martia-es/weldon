import type { CommandRunner, Repository } from "../core/ports.ts";
import { gitRepository } from "./git/repository.ts";
import { sandboxRunner } from "./sandbox/runner.ts";

/** Git and commands on this machine. */
export function localMachine(confirm?: (question: string) => Promise<boolean>): { runner: CommandRunner; repository: Repository } {
  const runner = sandboxRunner(confirm);
  return { runner, repository: gitRepository(runner) };
}
