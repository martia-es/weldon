import type { ProjectServices } from "../../application/workflow/project-services.ts";
import { sandboxRunner } from "./commands/execute-command.ts";
import { diskFiles } from "./files/local-project-files.ts";
import { gitRepository } from "./git/repository.ts";

/** Files, Git and commands on this machine. */
export function localMachine(confirm?: (question: string) => Promise<boolean>): ProjectServices {
  const runner = sandboxRunner(confirm);
  return { runner, repository: gitRepository(runner), files: diskFiles };
}
