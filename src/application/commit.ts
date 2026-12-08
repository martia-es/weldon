import { allowedFiles, fileAllowed, outOfScope, type Task } from "../domain/task/task.ts";
import { allowsNetwork } from "../domain/workflow/methodology.ts";
import type { Workspace } from "./workspace.ts";

export async function gitCommit(workspace: Workspace, task: Task, message: string, signal?: AbortSignal): Promise<string> {
  const { repository } = workspace;
  const top = repository.top(workspace.root);
  const dirty = repository.dirtyFiles(top).filter((file) => !file.split("/").some((part) => part === ".weldon" || part.startsWith(".env")));
  const files = dirty.filter((file) => !workspace.baseline.has(file));
  const skipped = dirty.filter((file) => workspace.baseline.has(file));
  const note = skipped.length ? `\nNot committed, already modified before this session: ${skipped.join(", ")}` : "";
  if (files.length === 0) throw new Error(`Nothing to commit from this session${note}`);

  // Catches what bash changed: one file outside the list rejects the whole commit.
  const allowed = allowedFiles(task.body);
  const outside = files.filter((file) => !fileAllowed(allowed, repository.pathFrom(workspace.root, top, file)));
  if (outside.length) throw new Error(outOfScope(outside, allowed));

  const full = `${message.trim()}\n\nWeldon-Task: ${task.meta.id}\nWeldon-Session: ${workspace.sessionId}`;
  const { code, output } = await repository.commit(top, files, full, { signal, allowNetwork: allowsNetwork(workspace.methodology) });
  if (code !== 0) throw new Error(`Commit failed\n${output}`);

  const hash = repository.head(top)!;
  const current = workspace.registry.load(task.meta.id);
  current.meta.commits.push(hash);
  workspace.registry.save(current);
  return `Committed ${hash.slice(0, 8)}: ${files.join(", ")}${note}`;
}
