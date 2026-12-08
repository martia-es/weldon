import type { CommandRunner, ProjectFiles, Repository } from "../core/ports.ts";
import { diskFiles } from "./files/project-files.ts";
import { gitRepository } from "./git/repository.ts";
import { sandboxRunner } from "./sandbox/runner.ts";

/** Files, Git and commands on this machine. */
export function localMachine(confirm?: (question: string) => Promise<boolean>): { runner: CommandRunner; repository: Repository; files: ProjectFiles } {
  const runner = sandboxRunner(confirm);
  return { runner, repository: gitRepository(runner), files: diskFiles };
}
