import type { CommandExecutor } from "../../../application/commands/command-executor.ts";
import type { GitRepository } from "../../../application/git/git-repository.ts";
import { createCommit } from "./create-commit.ts";
import { getCommitDiff } from "./get-commit-diff.ts";
import { getCurrentCommit } from "./get-current-commit.ts";
import { getRepositoryRoot } from "./get-repository-root.ts";
import { hashFileContent } from "./hash-file-content.ts";
import { listChangedFiles } from "./list-changed-files.ts";
import { resolveRepositoryPath } from "./resolve-repository-path.ts";
import { stageFiles } from "./stage-files.ts";
export function gitRepository(runner: CommandExecutor): GitRepository {
  return {
    topFolder: getRepositoryRoot,
    headCommit: getCurrentCommit,
    uncommittedFiles: listChangedFiles,
    contentHashes: hashFileContent,
    relativeToRoot: resolveRepositoryPath,
    commit(top, files, message, options) {
      stageFiles(top, files);
      return createCommit(runner, top, files, message, options);
    },
    commitPatch: getCommitDiff,
  };
}
