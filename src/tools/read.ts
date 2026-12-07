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

const readFile: Tool = {
  spec: spec("read_file", "Read a project file.", { path: string }),
  allowedIn: always,
  execute({ workspace, args }) {
    return readFileSync(inside(workspace.root, text(args, "path")), "utf8").slice(0, 50_000);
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
