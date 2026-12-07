import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import type { Methodology } from "./methodology.ts";
import type { ToolSpec } from "./provider.ts";
import type { TaskRegistry } from "./registry.ts";
import { definitionHash, STATUSES, type Status, type Task, type TaskType } from "./task.ts";
import { transition } from "./transitions.ts";

export interface Workspace {
  root: string;
  registry: TaskRegistry;
  methodology: Methodology;
  sessionId: string;
  activeTaskId?: string;
  revision(): string | undefined;
}

const TYPES: TaskType[] = ["feature", "fix", "maintenance", "investigation"];
const NOTES = ["Decisions", "Deliverable"];
const DEFINITION = ["Problem", "Expected outcome", "Scope", "Out of scope", "Acceptance criteria", "Verification plan", "Rationale", ...NOTES];

const string = { type: "string" } as const;
const spec = (name: string, description: string, properties: Record<string, object>): ToolSpec => ({
  name,
  description,
  parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
});

const SPECS: ToolSpec[] = [
  spec("read_file", "Read a project file.", { path: string }),
  spec("search", "Find lines containing a literal text in project files.", { text: string }),
  spec("create_task", "Capture a need as a new task in backlog.", { title: string, type: { type: "string", enum: TYPES } }),
  spec("update_task", "Replace one section of the active task. In \"Acceptance criteria\", write one \"- [ ] criterion\" per line.", { section: { type: "string", enum: DEFINITION }, content: string }),
  spec("request_transition", "Move the active task to another state.", { to: { type: "string", enum: [...STATUSES] } }),
];

export function activeTask(workspace: Workspace): Task | undefined {
  return workspace.activeTaskId ? workspace.registry.load(workspace.activeTaskId) : undefined;
}

/** Implementation tools (edit_file, bash, git_commit) do not exist yet: they need the sandbox first. */
export function allowedTools(task: Task | undefined): ToolSpec[] {
  const canUpdate = task && !task.meta.blocked && ["definition", "in_progress", "verify"].includes(task.meta.status);
  return SPECS.filter((tool) => tool.name !== "update_task" || canUpdate);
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

function inside(root: string, path: string): string {
  const base = realpathSync(root);
  const full = realpathSync(resolve(base, path));
  if (full !== base && !full.startsWith(base + sep)) throw new Error("Path is outside the project");
  if (basename(full).startsWith(".env")) throw new Error("Environment files are not readable");
  return full;
}

function search(root: string, text: string): string {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (found.length >= 50 || ["node_modules", ".git"].includes(entry.name) || entry.name.startsWith(".env")) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && statSync(path).size < 500_000) {
        readFileSync(path, "utf8").split("\n").forEach((line, i) => {
          if (found.length < 50 && line.includes(text)) found.push(`${relative(root, path)}:${i + 1}: ${line.slice(0, 200)}`);
        });
      }
    }
  };
  walk(root);
  return found.join("\n") || "No matches";
}

function replaceSection(body: string, name: string, content: string): string {
  if (/^##? /m.test(content)) throw new Error("Section content cannot contain headings of level 1 or 2");
  const block = `## ${name}\n${content.trim()}\n\n`;
  const pattern = new RegExp(`^## ${name}[ \\t]*\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, "m");
  if (pattern.test(body)) return body.replace(pattern, () => block);
  return body.includes("## History") ? body.replace("## History", () => `${block}## History`) : `${body}\n${block}`;
}

export function runTool(workspace: Workspace, name: string, args: Record<string, unknown>): string {
  const task = activeTask(workspace);
  if (!allowedTools(task).some((tool) => tool.name === name)) {
    throw new Error(`Tool "${name}" is not allowed ${task ? `while the task is ${task.meta.blocked ? "blocked" : task.meta.status}` : "without an active task"}`);
  }
  const arg = (key: string) => {
    const value = args[key];
    if (typeof value !== "string" || !value) throw new Error(`Argument "${key}" must be a non-empty string`);
    return value;
  };
  switch (name) {
    case "read_file":
      return readFileSync(inside(workspace.root, arg("path")), "utf8").slice(0, 50_000);
    case "search":
      return search(workspace.root, arg("text"));
    case "create_task": {
      const type = arg("type") as TaskType;
      if (!TYPES.includes(type)) throw new Error(`Unknown task type: ${type}`);
      const created = workspace.registry.create(arg("title"), type);
      if (!workspace.activeTaskId) activate(workspace, created.meta.id);
      return `Created ${created.meta.id}${workspace.activeTaskId === created.meta.id ? " (now active)" : ""}`;
    }
    case "update_task": {
      const section = arg("section");
      const allowed = task!.meta.status === "definition" ? DEFINITION : [...NOTES, "Acceptance criteria"];
      if (!allowed.includes(section)) throw new Error(`Section "${section}" cannot be changed in ${task!.meta.status}`);
      const content = arg("content");
      // The gates only count checkbox lines, so anything else would be silently ignored.
      if (section === "Acceptance criteria" && !content.trim().split("\n").every((line) => /^\s*(- \[[ xX]\] +\S.*)?$/.test(line))) {
        throw new Error('Write every acceptance criterion as a "- [ ] criterion" line');
      }
      const next = { ...task!, body: replaceSection(task!.body, section, content) };
      if (task!.meta.status !== "definition" && definitionHash(next) !== definitionHash(task!)) {
        throw new Error("Only checking criteria is allowed here; changing scope requires returning to definition");
      }
      workspace.registry.save(next);
      return `Updated "${section}"`;
    }
    case "request_transition": {
      if (!task) throw new Error("There is no active task");
      const result = transition(task, arg("to") as Status, { methodology: workspace.methodology, revision: workspace.revision() });
      if (!result.ok) throw new Error(result.reasons.join("; "));
      workspace.registry.save(result.task);
      return `${task.meta.id} is now ${result.task.meta.status}`;
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
