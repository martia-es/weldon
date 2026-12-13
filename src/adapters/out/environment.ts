import type { Environment } from "../../application/workflow/environment.ts";
import { diskFiles } from "./files/local-project-files.ts";
import { gitRepository } from "./git/repository.ts";
import { sandboxedRunner } from "./sandbox/sandboxed-runner.ts";

/** What the agent can use on this machine: commands, Git and files. */
export function createEnvironment(confirm?: (question: string) => Promise<boolean>): Environment {
  const runner = sandboxedRunner(confirm); // Commands run inside the sandbox.
  return {
    runner,
    repository: gitRepository(runner), // Git runs its commands through the same runner.
    files: diskFiles, // Files go straight to disk, outside the sandbox.
  };
}
