import { createHash } from "node:crypto";
import { parse, stringify } from "yaml";
import { splitFrontmatter } from "./frontmatter.ts";

export const STATUSES = [
  "backlog",
  "definition",
  "todo",
  "in_progress",
  "verify",
  "done",
  "cancelled",
] as const;
export type Status = (typeof STATUSES)[number];
export const TASK_TYPES = ["feature", "fix", "maintenance", "investigation"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

/** Sections that can still be written once the definition is approved. */
export const NOTE_SECTIONS = ["Decisions", "Deliverable"];
export const EDITABLE_SECTIONS = [
  "Problem",
  "Expected outcome",
  "Scope",
  "Out of scope",
  "Acceptance criteria",
  "Files",
  "Verification plan",
  "Rationale",
  ...NOTE_SECTIONS,
];
/** Where task files live, relative to the project root. They are versioned with the code. */
export const TASKS_FOLDER = "docs/tasks";
/** True for a project-relative path inside the tasks folder. */
export const isTaskPath = (file: string): boolean =>
  file === TASKS_FOLDER || file.startsWith(`${TASKS_FOLDER}/`);
/** Sections of a new task. */
export const TEMPLATE_SECTIONS = [
  "Problem",
  "Expected outcome",
  "Scope",
  "Out of scope",
  "Acceptance criteria",
  "Files",
  "Verification plan",
  "Open questions",
  "Decisions",
  "History",
];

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
  /** Branch the task is built on, and the one it started from. */
  branch?: string;
  base?: string;
  pr?: string;
  /** Set when a closed task is reopened. `commits` is how many were already delivered. */
  reopened?: { times: number; commits: number };
}

/** Closed tasks leave the board and live in the archive. */
export const isClosed = (status: Status) => status === "done" || status === "cancelled";

export interface Task {
  meta: TaskMeta;
  body: string;
}

export function parseTask(text: string): Task {
  const document = splitFrontmatter(text);
  if (!document) throw new Error("Task file has no frontmatter");
  const meta = parse(document.yaml) as TaskMeta;
  if (!STATUSES.includes(meta?.status)) throw new Error(`Invalid task status: ${meta?.status}`);
  return { meta, body: document.body.replace(/\r\n/g, "\n") };
}

export function serializeTask(task: Task): string {
  return `---\n${stringify(task.meta)}---\n${task.body}`;
}

/** Content of each `## ` section, keyed by title. Headings inside code fences are ignored. */
export function parseSections(body: string): Map<string, string> {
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

/** A suggested answer, written under its question. */
const OPTION = /^ {2}- option: /;

/** Questions not yet marked as answered. Any other text in the section counts as open. */
export function openQuestions(body: string): string[] {
  const section = parseSections(body).get("Open questions") ?? "";
  return section
    .split("\n")
    .filter((line) => line.trim() && !/^- \[[xX]\] /.test(line) && !OPTION.test(line))
    .map((line) => line.replace(/^- \[ \] /, ""));
}

/** Answers the agent suggested for a question, the recommended one first. */
export function suggestedAnswers(body: string, question: string): string[] {
  const lines = (parseSections(body).get("Open questions") ?? "").split("\n");
  const start = lines.indexOf(`- [ ] ${question}`);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !OPTION.test(line));
  return rest.slice(0, end === -1 ? rest.length : end).map((line) => line.replace(OPTION, ""));
}

export function recordAnswer(body: string, question: string, answer: string): string {
  const line = `- [x] ${question} → ${answer.replace(/\s+/g, " ").trim()}`;
  const content = (parseSections(body).get("Open questions") ?? "").replace(`- [ ] ${question}`, () => line);
  return replaceSection(body, "Open questions", content);
}

/** Paths the task may change: exact files, or folders ending in "/". */
export function allowedFiles(body: string): string[] {
  return (parseSections(body).get("Files") ?? "")
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*- /, "")
        .replace(/`/g, "")
        .trim()
        .replace(/^\.\//, ""),
    )
    .filter(Boolean);
}

/**
 * What the task may change: undefined is anything, an empty list is nothing. An investigation is not required to
 * list files, so without them it changes none.
 */
export function writeScope(task: Task): string[] | undefined {
  const files = allowedFiles(task.body);
  if (files.length > 0) return files;
  return task.meta.type === "investigation" ? [] : undefined;
}

export function isFileAllowed(allowed: string[] | undefined, path: string): boolean {
  return (
    allowed === undefined ||
    allowed.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry))
  );
}

/** Decisions the agent took on its own, to show them to the human before approval. */
export function assumptions(body: string): string[] {
  const section = parseSections(body).get("Decisions") ?? "";
  return [...section.matchAll(/^\s*(?:- )?Assumed:\s*(.+)$/gim)].map((m) => m[1]!.trim());
}

export function criteria(body: string): { text: string; checked: boolean }[] {
  const section = parseSections(body).get("Acceptance criteria") ?? "";
  return [...section.matchAll(/^\s*- \[([ xX])\] +(.+)$/gm)].map((m) => ({
    checked: m[1] !== " ",
    text: m[2]!.trim(),
  }));
}

const HASHED_SECTIONS = [
  "Problem",
  "Expected outcome",
  "Scope",
  "Out of scope",
  "Acceptance criteria",
  "Verification plan",
];

/** Changes when the agreed definition changes. Ticking a criterion does not count. */
export function definitionHash(task: Task): string {
  const all = parseSections(task.body);
  const content = HASHED_SECTIONS.map((name) => (all.get(name) ?? "").replace(/- \[[xX]\]/g, "- [ ]"));
  // Added only when present, so approvals given before these sections existed stay valid.
  const extra = ["Open questions", "Files"].flatMap((name) => (all.get(name) ? [name, all.get(name)] : []));
  return createHash("sha256")
    .update(JSON.stringify([task.meta.title, task.meta.type, content, ...extra]))
    .digest("hex")
    .slice(0, 12);
}

export function replaceSection(body: string, name: string, content: string): string {
  if (/^##? /m.test(content)) throw new Error("Section content cannot contain headings of level 1 or 2");
  const block = `## ${name}\n${content.trim()}\n\n`;
  const pattern = new RegExp(`^## ${name}[ \\t]*\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, "m");
  if (pattern.test(body)) return body.replace(pattern, () => block);
  return body.includes("## History")
    ? body.replace("## History", () => `${block}## History`)
    : `${body}\n${block}`;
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

export function outOfScopeMessage(files: string[], allowed: string[]): string {
  if (allowed.length === 0)
    return `Cannot change ${files.join(", ")}: this task lists no files. To change any, return the task to definition and list them in Files.`;
  return `Not in the approved files: ${files.join(", ")}. Approved: ${allowed.join(", ")}. To change them, return the task to definition.`;
}
