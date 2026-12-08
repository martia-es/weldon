import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { always, spec, string, text, type Tool } from "./tool.ts";

function inside(root: string, path: string): string {
  const base = realpathSync(root);
  const full = realpathSync(resolve(base, path));
  if (full !== base && !full.startsWith(base + sep)) throw new Error("Path is outside the project");
  if (basename(full).startsWith(".env")) throw new Error("Environment files are not readable");
  return full;
}

/** Project files, without dependencies, Git, Weldon state or environment files. */
function projectFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", ".git", ".weldon"].includes(entry.name) || entry.name.startsWith(".env")) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return projectFiles(path);
    return entry.isFile() ? [path] : [];
  });
}

function search(root: string, text: string): string {
  const found: string[] = [];
  for (const path of projectFiles(root)) {
    if (found.length >= 50) break;
    if (statSync(path).size >= 500_000) continue;
    readFileSync(path, "utf8").split("\n").forEach((line, i) => {
      if (found.length < 50 && line.includes(text)) found.push(`${relative(root, path)}:${i + 1}: ${line.slice(0, 200)}`);
    });
  }
  return found.join("\n") || "No matches";
}

const READ_LIMIT = 50_000;

/** Whole lines from `offset`, saying what was left out so the model does not take a part for the whole. */
function page(content: string, offset: number): string {
  const lines = content.split("\n");
  const rest = lines.slice(offset - 1).join("\n");
  if (rest.length <= READ_LIMIT) return rest;
  const end = rest.lastIndexOf("\n", READ_LIMIT);
  // A single line longer than the limit is cut, and the next page starts after it.
  const shown = rest.slice(0, end > 0 ? end : READ_LIMIT);
  const last = offset + shown.split("\n").length - 1;
  const cut = end > 0 ? "" : ` Line ${last} was cut.`;
  const more = last < lines.length ? ` Call read_file with offset ${last + 1} to continue.` : "";
  return `${shown}\n[Truncated: lines ${offset}-${last} of ${lines.length}.${cut}${more}]`;
}

const readSpec = spec("read_file", "Read a project file. Long files come in parts: pass offset to continue.", { path: string, offset: { type: "integer", minimum: 1, description: "First line to read, from 1" } });

const readFile: Tool = {
  spec: { ...readSpec, parameters: { ...readSpec.parameters, required: ["path"] } },
  allowedIn: always,
  execute({ workspace, args }) {
    const content = readFileSync(inside(workspace.root, text(args, "path")), "utf8");
    return page(content, Math.max(1, Math.trunc(Number(args.offset)) || 1));
  },
};

const listFiles: Tool = {
  spec: spec("list_files", "List the project files. Use it before searching or reading.", {}),
  allowedIn: always,
  execute({ workspace }) {
    const files = projectFiles(workspace.root).map((path) => relative(workspace.root, path)).sort();
    const more = files.length > 500 ? `\n(${files.length - 500} more)` : "";
    return files.slice(0, 500).join("\n") + more || "The project has no files";
  },
};

const searchText: Tool = {
  spec: spec("search", "Find lines containing a literal text in project files.", { text: string }),
  allowedIn: always,
  execute({ workspace, args }) {
    return search(workspace.root, text(args, "text"));
  },
};

export const READ_TOOLS: Tool[] = [readFile, listFiles, searchText];
