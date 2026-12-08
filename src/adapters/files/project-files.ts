import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { ProjectFiles } from "../../core/ports.ts";
import { fileAllowed, outOfScope } from "../../core/task/task.ts";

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

function search(root: string, text: string, limit: number): string[] {
  const found: string[] = [];
  for (const path of projectFiles(root)) {
    if (found.length >= limit) break;
    if (statSync(path).size >= 500_000) continue;
    readFileSync(path, "utf8").split("\n").forEach((line, i) => {
      if (found.length < limit && line.includes(text)) found.push(`${relative(root, path)}:${i + 1}: ${line.slice(0, 200)}`);
    });
  }
  return found;
}

/** Resolves a path to be written, rejecting escapes and Weldon or Git state. */
function writablePath(root: string, path: string): string {
  const base = realpathSync(root);
  let current = resolve(base, path);
  const missing: string[] = [];
  // lstat, unlike existsSync, also sees dangling symlinks.
  while (!lstatSync(current, { throwIfNoEntry: false })) {
    missing.unshift(basename(current));
    current = dirname(current);
  }
  const full = resolve(realpathSync(current), ...missing);
  if (!full.startsWith(base + sep)) throw new Error("Path is outside the project");
  // Case-insensitive because the default macOS filesystem is.
  if (relative(base, full).split(sep).some((part) => [".git", ".weldon"].includes(part.toLowerCase()))) {
    throw new Error("Weldon and Git state cannot be edited");
  }
  return full;
}

function editFile(root: string, path: string, oldText: string, newText: string, allowed: string[]): string {
  const full = writablePath(root, path);
  if (!fileAllowed(allowed, relative(realpathSync(root), full))) throw new Error(outOfScope([path], allowed));
  if (!oldText) {
    if (existsSync(full)) throw new Error("File exists; provide old_text to change it");
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, newText, { flag: "wx" });
    return `Created ${path}`;
  }
  const content = readFileSync(full, "utf8");
  const parts = content.split(oldText);
  if (parts.length !== 2) throw new Error(`old_text must appear exactly once (found ${parts.length - 1})`);
  writeFileSync(full, parts.join(newText));
  return `Edited ${path}`;
}

export const diskFiles: ProjectFiles = {
  read: (root, path) => readFileSync(inside(root, path), "utf8"),
  list: (root) => projectFiles(root).map((path) => relative(root, path)),
  search,
  edit: editFile,
};
