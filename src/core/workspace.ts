import type { CommandRunner, ProjectFiles, Repository } from "./ports.ts";
import type { Methodology } from "./workflow/methodology.ts";
import type { TaskRegistry } from "./task/registry.ts";
import type { Task } from "./task/task.ts";

export interface Workspace {
  root: string;
  registry: TaskRegistry;
  methodology: Methodology;
  runner: CommandRunner;
  repository: Repository;
  files: ProjectFiles;
  sessionId: string;
  activeTaskId?: string;
  revision(): string | undefined;
  /** Files already modified when the session started; they are never committed. */
  baseline: Set<string>;
  /** Asks the human. */
  confirm?(question: string): Promise<boolean>;
  /** Tasks are built in their own worktree, so only the harness may start them. */
  isolated?: boolean;
  /** Points `root` at the active task's worktree. */
  sync?(): void;
  /** Removes the worktree of a task that will not be built, unless it has pending work. */
  release?(id: string): string;
  /** Number of user messages in this session. */
  turn?: number;
  /** Turn in which each question was asked. */
  asked?: Map<string, number>;
}

export function activeTask(workspace: Workspace): Task | undefined {
  return workspace.activeTaskId ? workspace.registry.load(workspace.activeTaskId) : undefined;
}

/** Associates the session with the task it works on. */
export function activate(workspace: Workspace, id: string): void {
  const task = workspace.registry.load(id);
  if (!task.meta.sessions.includes(workspace.sessionId)) {
    task.meta.sessions.push(workspace.sessionId);
    workspace.registry.save(task);
  }
  workspace.activeTaskId = id;
}

