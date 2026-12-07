import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseTask, serializeTask, type Task, type TaskType } from "./task.ts";

const TEMPLATE = ["Problem", "Expected outcome", "Scope", "Out of scope", "Acceptance criteria", "Files", "Verification plan", "Open questions", "Decisions", "History"]
  .map((title) => `## ${title}\n`)
  .join("\n");

export class TaskRegistry {
  readonly dir: string;
  readonly archive: string;

  constructor(projectRoot: string) {
    this.dir = join(projectRoot, ".weldon", "tasks");
    this.archive = join(this.dir, "archive");
  }

  create(title: string, type: TaskType = "feature", now = new Date()): Task {
    mkdirSync(this.archive, { recursive: true });
    const last = Math.max(0, ...[...this.ids(this.dir), ...this.ids(this.archive)].map((id) => Number(id.slice(2))));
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

  /** Writes atomically. Done tasks live in the archive. */
  save(task: Task): void {
    const done = task.meta.status === "done";
    const name = `${task.meta.id}.md`;
    const target = join(done ? this.archive : this.dir, name);
    mkdirSync(this.archive, { recursive: true });
    writeFileSync(`${target}.tmp`, serializeTask(task));
    renameSync(`${target}.tmp`, target);
    rmSync(join(done ? this.dir : this.archive, name), { force: true });
  }

  /** Active tasks only; pass `includeDone` to read the archive too. */
  list(includeDone = false): Task[] {
    const ids = [...this.ids(this.dir), ...(includeDone ? this.ids(this.archive) : [])];
    return ids.sort().map((id) => this.load(id));
  }

  private ids(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((file) => /^(T-\d+)\.md$/.exec(file)?.[1] ?? []);
  }
}
