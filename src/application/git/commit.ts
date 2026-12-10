import { isFileAllowed, outOfScopeMessage, type Task, writeScope } from "../../domain/task/task.ts";
import { allowsNetwork } from "../../domain/workflow/methodology.ts";
import type { Workspace } from "../workflow/workspace.ts";

export async function commitSessionChanges(
  workspace: Workspace,
  task: Task,
  message: string,
  signal?: AbortSignal,
): Promise<string> {
  const { repository } = workspace;
  const topFolder = repository.topFolder(workspace.root);
  const uncommitted = repository
    .uncommittedFiles(topFolder)
    .filter((file) => !file.split("/").some((part) => part === ".weldon" || part.startsWith(".env")));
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
  if (outside.length) throw new Error(outOfScopeMessage(outside, allowed!));

  const fullMessage = `${message.trim()}\n\nWeldon-Task: ${task.meta.id}\nWeldon-Session: ${workspace.sessionId}`;
  const { code, output } = await repository.commit(topFolder, files, fullMessage, {
    signal,
    allowNetwork: allowsNetwork(workspace.methodology),
  });
  if (code !== 0) throw new Error(`Commit failed\n${output}`);

  const hash = repository.headCommit(topFolder)!;
  const current = workspace.registry.load(task.meta.id);
  current.meta.commits.push(hash);
  workspace.registry.save(current);
  return `Committed ${hash.slice(0, 8)}: ${files.join(", ")}${note}`;
}
