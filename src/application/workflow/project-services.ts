import type { CommandExecutor } from "../commands/command-executor.ts";
import type { ProjectFiles } from "../files/project-files.ts";
import type { GitRepository } from "../git/git-repository.ts";

export interface ProjectServices {
  runner: CommandExecutor;
  repository: GitRepository;
  files: ProjectFiles;
}
