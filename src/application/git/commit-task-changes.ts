import {
  isFileAllowed,
  isTaskPath,
  outOfScopeMessage,
  type Task,
  writeScope,
} from "../../domain/task/task.ts";
import { allowsNetwork } from "../../domain/workflow/methodology.ts";
import { attr } from "../../ports/telemetry.ts";
import type { Workspace } from "../workflow/workspace.ts";

export async function commitSessionChanges(
  workspace: Workspace,
  task: Task,
  message: string,
  signal?: AbortSignal,
): Promise<string> {
  const { repository } = workspace;
  const topFolder = repository.topFolder(workspace.root);
  const changed = repository.uncommittedFiles(topFolder);
  const uncommitted = changed.filter(
    (file) =>
      !isTaskPath(file) && !file.split("/").some((part) => part === ".weldon" || part.startsWith(".env")),
  );
  // Task files travel with the work, so their history is versioned with the code.
  const taskFiles = changed.filter(isTaskPath);
  const files = uncommitted.filter((file) => !workspace.preexistingChanges.has(file));
  const skipped = uncommitted.filter((file) => workspace.preexistingChanges.has(file));
  const note = skipped.length
    ? `\nNot committed, already modified before this session: ${skipped.join(", ")}`
    : "";
  if (files.length === 0) throw new Error(`Nothing to commit from this session${note}`);

  // Catches what bash changed: one file outside the list rejects the whole commit.
  const allowed = writeScope(task);
  const outside = files.filter(
    (file) => !isFileAllowed(allowed, repository.relativeToRoot(workspace.root, topFolder, file)),
  );
  const change = (inScope: boolean, outsideFiles: string[] = []) =>
    workspace.telemetry?.start(
      "task",
      "task change",
    )({
      failed: !inScope,
      attributes: {
        [attr.taskId]: task.meta.id,
        [attr.changeFiles]: files,
        [attr.changeInScope]: inScope,
        [attr.changeOutside]: outsideFiles,
      },
    });
  if (outside.length) {
    change(false, outside);
    throw new Error(outOfScopeMessage(outside, allowed!));
  }

  const fullMessage = `${message.trim()}\n\nWeldon-Task: ${task.meta.id}\nWeldon-Session: ${workspace.sessionId}`;
  const { code, output } = await repository.commit(topFolder, [...files, ...taskFiles], fullMessage, {
    signal,
    allowNetwork: allowsNetwork(workspace.methodology),
  });
  if (code !== 0) throw new Error(`Commit failed\n${output}`);
  change(true);

  const hash = repository.headCommit(topFolder)!;
  const current = workspace.registry.load(task.meta.id);
  current.meta.commits.push(hash);
  workspace.registry.save(current);
  return `Committed ${hash.slice(0, 8)}: ${files.join(", ")}${note}`;
}
