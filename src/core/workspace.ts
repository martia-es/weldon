import type { Machine } from "./ports.ts";
import type { Methodology } from "./workflow/methodology.ts";
import type { TaskRegistry } from "./task/registry.ts";
import type { Task } from "./task/task.ts";

/** The work being done and how it must be done. */
export interface Project {
  /** The task's worktree while it is being built. */
  root: string;
  registry: TaskRegistry;
  methodology: Methodology;
}

/** What belongs to the conversation in course. */
export interface Conversation {
  sessionId: string;
  activeTaskId?: string;
  /** Number of user messages in this session. */
  turn?: number;
  /** Turn in which each question was asked. */
  asked?: Map<string, number>;
}

/** Present when tasks are built in their own worktree, so only the harness may start them. */
export interface Worktrees {
  /** Points `root` at the active task's worktree. */
  sync(): void;
  /** Removes the worktree of a task that will not be built, unless it has pending work. */
  release(id: string): string;
}

/** Everything a session works with. Take only the parts you need. */
export interface Workspace extends Project, Machine, Conversation {
  /** Files already modified when the session started; they are never committed. */
  baseline: Set<string>;
  /** Asks the human. */
  confirm?(question: string): Promise<boolean>;
  worktrees?: Worktrees;
}

/** Commit the work is on. */
export function revision({ repository, root }: Pick<Workspace, "repository" | "root">): string | undefined {
  return repository.head(root);
}

export function activeTask(workspace: Pick<Workspace, "registry" | "activeTaskId">): Task | undefined {
  return workspace.activeTaskId ? workspace.registry.load(workspace.activeTaskId) : undefined;
}

/** Associates the session with the task it works on. */
export function activate(workspace: Pick<Workspace, "registry" | "sessionId" | "activeTaskId">, id: string): void {
  const task = workspace.registry.load(id);
  if (!task.meta.sessions.includes(workspace.sessionId)) {
    task.meta.sessions.push(workspace.sessionId);
    workspace.registry.save(task);
  }
  workspace.activeTaskId = id;
}

