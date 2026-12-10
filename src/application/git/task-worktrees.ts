export interface Isolation {
  /** Points the workspace at the worktree of the active task, or back at the project. */
  switchToActiveTaskFolder(): void;
  /** Creates the worktree of a task that is about to be built. */
  createWorktree(id: string, signal?: AbortSignal): Promise<string>;
  deliveryLabel: string;
  /** Publishes the branch and removes the worktree. Returns what happened. */
  deliver(id: string): string;
}

export interface Worktrees {
  /** Points `root` at the active task's worktree. */
  switchToActiveTaskFolder(): void;
  /** Removes the worktree of a task that will not be built, unless it has pending work. */
  removeWorktree(id: string): string;
}
