// What the board, a task and a diff look like, as plain text with colors. The Ink views share the grouping and the checklist.
import { styleText } from "node:util";
import { parseSections, type Status, type Task } from "../../../../domain/task/task.ts";
import type { Methodology } from "../../../../domain/workflow/methodology.ts";
import { unmetReason } from "../../../../domain/workflow/transitions.ts";
import { wrap } from "./render-conversation.ts";

const label = (name: string) => name.replace(/_/g, " ");

export interface Column {
  title: string;
  tasks: Task[];
}

/** Open tasks by state, in the order work moves. Blocked ones are apart. */
export function columns(tasks: Task[]): Column[] {
  const of = (status: Status) => tasks.filter((t) => !t.meta.blocked && t.meta.status === status);
  return [
    ...(["backlog", "definition", "todo", "in_progress", "verify"] as const).map((status) => ({
      title: label(status),
      tasks: of(status),
    })),
    { title: "blocked", tasks: tasks.filter((t) => t.meta.blocked) },
  ];
}

export function boardText(tasks: Task[]): string {
  return columns(tasks)
    .filter((column) => column.tasks.length > 0)
    .map(({ title, tasks }) =>
      [
        styleText("bold", `${title.toUpperCase()} (${tasks.length})`),
        ...tasks.map(({ meta }) => `  ${styleText("cyan", meta.id)}  ${meta.title}`),
      ].join("\n"),
    )
    .join("\n\n");
}

/** What the task needs to move on, and whether it has it. Approvals are asked for apart. */
export function checklist(task: Task, methodology: Methodology): { name: string; met: boolean }[] {
  const next = (
    { backlog: "todo", definition: "todo", todo: "todo", in_progress: "verify", verify: "done" } as Partial<
      Record<Status, Status>
    >
  )[task.meta.status];
  if (!next) return [];
  const gates = methodology.types[task.meta.type]?.gates?.[next] ?? methodology.gates[next] ?? [];
  // Results of checks and acceptance are only known at review.
  return gates
    .filter(
      (condition) =>
        !condition.startsWith("approval:") &&
        condition !== "checks_passed" &&
        condition !== "criteria_checked",
    )
    .map((condition) => ({ name: label(condition), met: !unmetReason(condition, task, { methodology }) }));
}

export function taskText(task: Task, methodology: Methodology): string {
  const { id, title, status, blocked } = task.meta;
  const marks = checklist(task, methodology).map(({ name, met }) =>
    styleText(met ? "green" : "yellow", `${met ? "✔" : "✘"} ${name}`),
  );
  const body = [...parseSections(task.body)]
    .filter(([name, content]) => content && name !== "History")
    .map(([name, content]) => `\n${styleText("bold", name)}\n${wrap(content)}`);
  return [
    `${styleText("cyan", id)} ${styleText("bold", title)}  ${styleText("gray", blocked ? `blocked: ${blocked.reason}` : label(status))}`,
    ...(marks.length ? [marks.join("  ")] : []),
    ...body,
  ].join("\n");
}

/** Added lines in green and removed ones in red. Control characters in the code are dropped. */
export function colorDiff(diff: string): string {
  let inHunk = false;
  return diff
    .split("\n")
    .map((raw) => {
      const line = raw.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
      if (line.startsWith("diff --git") || line.startsWith("commit ")) {
        inHunk = false;
        return styleText("bold", line);
      }
      if (line.startsWith("@@")) {
        inHunk = true;
        return styleText("cyan", line);
      }
      if (line.startsWith("⚠")) return styleText("yellow", line);
      if (inHunk && line.startsWith("+")) return styleText("green", line);
      if (inHunk && line.startsWith("-")) return styleText("red", line);
      return line;
    })
    .join("\n");
}
