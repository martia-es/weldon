import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskRepository } from "../../../application/tasks/task-repository.ts";
import {
  isClosed,
  parseTask,
  serializeTask,
  type Task,
  type TaskType,
  TEMPLATE_SECTIONS,
} from "../../../domain/task/task.ts";

const TEMPLATE = TEMPLATE_SECTIONS.map((title) => `## ${title}\n`).join("\n");

export class FileTaskRegistry implements TaskRepository {
  readonly dir: string;
  readonly archive: string;

  constructor(projectRoot: string) {
    this.dir = join(projectRoot, ".weldon", "tasks");
    this.archive = join(this.dir, "archive");
  }

  create(title: string, type: TaskType = "feature", now = new Date()): Task {
    mkdirSync(this.archive, { recursive: true });
    const last = Math.max(
      0,
      ...[...this.ids(this.dir), ...this.ids(this.archive)].map((id) => Number(id.slice(2))),
    );
    const task: Task = {
      meta: {
        id: `T-${String(last + 1).padStart(4, "0")}`,
        title,
        type,
        status: "backlog",
        blocked: null,
        requirements: [],
        sessions: [],
        commits: [],
        verifications: [],
        approvals: [],
        created: now.toISOString().slice(0, 10),
      },
      body: TEMPLATE,
    };
    // `wx` fails instead of overwriting an existing task.
    writeFileSync(join(this.dir, `${task.meta.id}.md`), serializeTask(task), { flag: "wx" });
    return task;
  }

  load(id: string): Task {
    if (!/^T-\d+$/.test(id)) throw new Error(`Invalid task id: ${id}`);
    const path = [this.dir, this.archive].map((dir) => join(dir, `${id}.md`)).find((p) => existsSync(p));
    if (!path) throw new Error(`Task not found: ${id}`);
    return parseTask(readFileSync(path, "utf8"));
  }

  /** Writes atomically. Closed tasks live in the archive. */
  save(task: Task): void {
    const closed = isClosed(task.meta.status);
    const name = `${task.meta.id}.md`;
    const target = join(closed ? this.archive : this.dir, name);
    mkdirSync(this.archive, { recursive: true });
    writeFileSync(`${target}.tmp`, serializeTask(task));
    renameSync(`${target}.tmp`, target);
    rmSync(join(closed ? this.dir : this.archive, name), { force: true });
  }

  /** Open tasks only; pass `includeClosed` to read the archive too. */
  list(includeClosed = false): Task[] {
    const ids = [...this.ids(this.dir), ...(includeClosed ? this.ids(this.archive) : [])];
    return ids.sort().map((id) => this.load(id));
  }

  private ids(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((file) => /^(T-\d+)\.md$/.exec(file)?.[1] ?? []);
  }
}
