import type { GitRepository } from "../../ports/git-repository.ts";
import type { CommandExecutor } from "../../ports/process-executor.ts";
import type { ProjectFiles } from "../../ports/project-files.ts";

export interface Environment {
  runner: CommandExecutor;
  repository: GitRepository;
  files: ProjectFiles;
}
