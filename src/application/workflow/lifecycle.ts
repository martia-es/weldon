// Blocking, cancelling and reopening, shared by the user's commands and the agent's tools.
import { cancelTask, reopenTask, setBlocked } from "../../domain/workflow/transitions.ts";
import { activate, type Workspace } from "../workflow/workspace.ts";

export function block(
  workspace: Pick<Workspace, "registry">,
  id: string,
  reason: string,
  unblockWhen: string,
): string {
  workspace.registry.save(setBlocked(workspace.registry.load(id), { reason, unblock_when: unblockWhen }));
  return `${id} is blocked`;
}

export function unblock(workspace: Pick<Workspace, "registry">, id: string): string {
  const task = setBlocked(workspace.registry.load(id), null);
  workspace.registry.save(task);
  return `${id} is unblocked, in ${task.meta.status}`;
}

export function cancel(workspace: Workspace, id: string, reason: string): string {
  workspace.registry.save(cancelTask(workspace.registry.load(id), reason));
  const released = workspace.worktrees?.removeWorktree(id) ?? "";
  if (workspace.activeTaskId === id) workspace.activeTaskId = undefined;
  return `${id} is cancelled${released}`;
}

export function reopen(workspace: Pick<Workspace, "registry">, id: string, reason: string): string {
  workspace.registry.save(reopenTask(workspace.registry.load(id), reason));
  return `${id} is open again, in definition`;
}

/** Whether the session can move on to another task. */
export function canSwitchTask(workspace: Pick<Workspace, "registry" | "activeTaskId">): boolean {
  if (!workspace.activeTaskId) return true;
  const { status, blocked } = workspace.registry.load(workspace.activeTaskId).meta;
  return !!blocked || status === "done" || status === "cancelled";
}

export function activateIfFree(workspace: Workspace, id: string): boolean {
  if (!canSwitchTask(workspace)) return false;
  activate(workspace, id);
  workspace.worktrees?.switchToActiveTaskFolder();
  return true;
}
