// Tells the agent's uncommitted changes from the user's across restarts, so a resumed session can commit its own.
import type { Workspace } from "../workflow/workspace.ts";

type Reader = Pick<Workspace, "repository" | "root">;

/** What the session has changed and not committed, with a fingerprint of each file. */
export function uncommittedSessionFiles({
  repository,
  root,
  preexistingChanges,
}: Reader & Pick<Workspace, "preexistingChanges">): Record<string, string> {
  return repository.contentHashes(
    root,
    repository.uncommittedFiles(root).filter((file) => !preexistingChanges.has(file)),
  );
}

/** Files to leave out of commits: all modified ones except those still exactly as the session left them. */
export function preexistingChangesOnResume(
  { repository, root }: Reader,
  left: Record<string, string>,
): Set<string> {
  const dirty = repository.uncommittedFiles(root);
  const now = repository.contentHashes(root, dirty);
  return new Set(dirty.filter((file) => !left[file] || left[file] !== now[file]));
}
