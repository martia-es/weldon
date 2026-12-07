import { createHash } from "node:crypto";
import { parse, stringify } from "yaml";

export const STATUSES = ["backlog", "definition", "todo", "in_progress", "verify", "done"] as const;
export type Status = (typeof STATUSES)[number];
export type TaskType = "feature" | "fix" | "maintenance" | "investigation";

export interface Approval {
  kind: "definition" | "result";
  by: string;
  at: string;
  /** Definition hash or code revision, depending on `kind`. */
  revision: string;
  invalidated?: boolean;
}

export interface Verification {
  check: string;
  command: string;
  exit_code: number;
  revision: string;
  at: string;
}

export interface TaskMeta {
  id: string;
  title: string;
  type: TaskType;
  status: Status;
  blocked: { reason: string; unblock_when: string } | null;
  requirements: string[];
  sessions: string[];
  commits: string[];
  verifications: Verification[];
  approvals: Approval[];
  created: string;
}

export interface Task {
  meta: TaskMeta;
  body: string;
}

export function parseTask(text: string): Task {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error("Task file has no frontmatter");
  const meta = parse(match[1]!) as TaskMeta;
  if (!STATUSES.includes(meta?.status)) throw new Error(`Invalid task status: ${meta?.status}`);
  return { meta, body: match[2]!.replace(/\r\n/g, "\n") };
}

export function serializeTask(task: Task): string {
  return `---\n${stringify(task.meta)}---\n${task.body}`;
}

/** Content of each `## ` section, keyed by title. Headings inside code fences are ignored. */
export function sections(body: string): Map<string, string> {
  const result = new Map<string, string>();
  let title: string | undefined;
  let fenced = false;
  for (const line of body.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = fenced ? null : /^## +(.+?)\s*$/.exec(line);
    if (heading) {
      title = heading[1]!;
      result.set(title, result.get(title) ?? "");
    } else if (title) {
      result.set(title, `${result.get(title)}${line}\n`);
    }
  }
  for (const [key, value] of result) result.set(key, value.trim());
  return result;
}

/** Questions not yet marked as answered. Any other text in the section counts as open. */
export function openQuestions(body: string): string[] {
  const section = sections(body).get("Open questions") ?? "";
  return section
    .split("\n")
    .filter((line) => line.trim() && !/^- \[[xX]\] /.test(line))
    .map((line) => line.replace(/^- \[ \] /, ""));
}

/** Paths the task may change: exact files, or folders ending in "/". */
export function allowedFiles(body: string): string[] {
  return (sections(body).get("Files") ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*- /, "").replace(/`/g, "").trim().replace(/^\.\//, ""))
    .filter(Boolean);
}

/** An empty list means the task does not restrict files. */
export function fileAllowed(allowed: string[], path: string): boolean {
  return allowed.length === 0 || allowed.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry));
}

export function criteria(body: string): { text: string; checked: boolean }[] {
  const section = sections(body).get("Acceptance criteria") ?? "";
  return [...section.matchAll(/^\s*- \[([ xX])\] +(.+)$/gm)].map((m) => ({
    checked: m[1] !== " ",
    text: m[2]!.trim(),
  }));
}

const DEFINITION_SECTIONS = ["Problem", "Expected outcome", "Scope", "Out of scope", "Acceptance criteria", "Verification plan"];

/** Changes when the agreed definition changes. Ticking a criterion does not count. */
export function definitionHash(task: Task): string {
  const all = sections(task.body);
  const content = DEFINITION_SECTIONS.map((name) => (all.get(name) ?? "").replace(/- \[[xX]\]/g, "- [ ]"));
  // Added only when present, so approvals given before these sections existed stay valid.
  const extra = ["Open questions", "Files"].flatMap((name) => (all.get(name) ? [name, all.get(name)] : []));
  return createHash("sha256")
    .update(JSON.stringify([task.meta.title, task.meta.type, content, ...extra]))
    .digest("hex")
    .slice(0, 12);
}

export function addHistory(body: string, entry: string): string {
  const lines = body.trimEnd().split("\n");
  const start = lines.findIndex((line) => /^## +History\s*$/.test(line));
  if (start === -1) return `${lines.join("\n")}\n\n## History\n- ${entry}\n`;
  let end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  if (end === -1) end = lines.length;
  while (end > start + 1 && lines[end - 1] === "") end--;
  lines.splice(end, 0, `- ${entry}`);
  return `${lines.join("\n")}\n`;
}
