import type { Task } from "../../domain/task/task.ts";
import { allowsNetwork } from "../../domain/workflow/methodology.ts";
import type { Workspace } from "../workflow/workspace.ts";

function branchName(task: Task): string {
  const slug = task.meta.title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  // A reopened task that was delivered needs a branch of its own.
  const again = task.meta.reopened ? `-r${task.meta.reopened.times}` : "";
  return `weldon/${task.meta.id}-${slug.slice(0, 40).replace(/-$/, "")}${again}`;
}

/** Creates the task branch and worktree, then prepares a newly created worktree. */
export async function startTaskWorktree(
  id: string,
  signal: AbortSignal | undefined,
  {
    workspace,
    currentBranch,
    isFresh,
    ensureWorktree,
    switchToActiveTaskFolder,
    prepare,
  }: {
    workspace: Workspace;
    currentBranch: () => string;
    isFresh: (id: string) => boolean;
    ensureWorktree: (task: Task) => string;
    switchToActiveTaskFolder: () => void;
    prepare: (folder: string, command: string, allowNetwork: boolean, signal?: AbortSignal) => Promise<void>;
  },
): Promise<string> {
  const task = workspace.registry.load(id);
  if (!task.meta.branch) {
    const base = currentBranch();
    task.meta.branch = branchName(task);
    if (base) task.meta.base = base;
  }
  const fresh = isFresh(id);
  const folder = ensureWorktree(task);
  workspace.registry.save(task);
  switchToActiveTaskFolder();
  const { setup } = workspace.methodology;
  const untouched = task.meta.commits.length === (task.meta.reopened?.commits ?? 0);
  if (fresh && setup) await prepare(folder, setup, allowsNetwork(workspace.methodology, untouched), signal);
  return `Working on branch ${task.meta.branch} in ${folder}`;
}
