// Port: where tasks are kept.
import type { Task, TaskType } from "../../domain/task/task.ts";

export interface TaskRepository {
  create(title: string, type?: TaskType, now?: Date): Task;
  /** Throws when there is no such task. */
  load(id: string): Task;
  save(task: Task): void;
  /** Open tasks only; pass `includeClosed` to read the closed ones too. */
  list(includeClosed?: boolean): Task[];
}
