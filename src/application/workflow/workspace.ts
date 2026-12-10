import type { Task } from "../../domain/task/task.ts";
import type { Methodology } from "../../domain/workflow/methodology.ts";
import type { Worktrees } from "../git/task-worktrees.ts";
import type { TaskRepository } from "../tasks/task-repository.ts";
import type { Telemetry } from "../telemetry/telemetry.ts";
import type { ProjectServices } from "./project-services.ts";

/** The work being done and how it must be done. */
export interface Project {
  /** The task's worktree while it is being built. */
  root: string;
  registry: TaskRepository;
  methodology: Methodology;
}

/** What belongs to the conversation in course. */
export interface Conversation {
  sessionId: string;
  activeTaskId?: string;
  /** Number of user messages in this session. */
  turnNumber?: number;
  /** Turn in which each question was asked. */
  questionTurns?: Map<string, number>;
}

/** Everything a session works with. Take only the parts you need. */
export interface Workspace extends Project, ProjectServices, Conversation {
  /** Files already modified when the session started; they are never committed. */
  preexistingChanges: Set<string>;
  /** Asks the human. */
  confirm?(question: string): Promise<boolean>;
  worktrees?: Worktrees;
  telemetry?: Telemetry;
}

/** Commit the work is on. */
export function currentCommit({
  repository,
  root,
}: Pick<Workspace, "repository" | "root">): string | undefined {
  return repository.headCommit(root);
}

export function activeTask(workspace: Pick<Workspace, "registry" | "activeTaskId">): Task | undefined {
  return workspace.activeTaskId ? workspace.registry.load(workspace.activeTaskId) : undefined;
}

/** Associates the session with the task it works on. */
export function activate(
  workspace: Pick<Workspace, "registry" | "sessionId" | "activeTaskId">,
  id: string,
): void {
  const task = workspace.registry.load(id);
  if (!task.meta.sessions.includes(workspace.sessionId)) {
    task.meta.sessions.push(workspace.sessionId);
    workspace.registry.save(task);
  }
  workspace.activeTaskId = id;
}
