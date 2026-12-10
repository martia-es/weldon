// Tells the agent's uncommitted changes from the user's across restarts, so a resumed session can commit its own.
import type { Workspace } from "./workspace.ts";

type Reader = Pick<Workspace, "repository" | "root">;

/** What the session has changed and not committed, with a fingerprint of each file. */
export function uncommittedSessionFiles({ repository, root, baseline }: Reader & Pick<Workspace, "baseline">): Record<string, string> {
  return repository.fingerprints(root, repository.dirtyFiles(root).filter((file) => !baseline.has(file)));
}

/** Files to leave out of commits: all modified ones except those still exactly as the session left them. */
export function preexistingChangesOnResume({ repository, root }: Reader, left: Record<string, string>): Set<string> {
  const dirty = repository.dirtyFiles(root);
  const now = repository.fingerprints(root, dirty);
  return new Set(dirty.filter((file) => !left[file] || left[file] !== now[file]));
}
