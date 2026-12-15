import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { isFileAllowed, isTaskPath, outOfScopeMessage, TASKS_FOLDER } from "../../../domain/task/task.ts";
import type { ProjectFiles } from "../../../ports/project-files.ts";

function resolveReadablePath(root: string, path: string): string {
  const base = realpathSync(root);
  const full = realpathSync(resolve(base, path));
  if (full !== base && !full.startsWith(base + sep)) throw new Error("Path is outside the project");
  if (basename(full).startsWith(".env")) throw new Error("Environment files are not readable");
  return full;
}

/** Project files, without dependencies, Git, Weldon state or environment files. */
function projectFiles(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", ".git", ".weldon"].includes(entry.name) || entry.name.startsWith(".env")) return [];
    const path = join(dir, entry.name);
    if (isTaskPath(relative(root, path).split(sep).join("/"))) return [];
    if (entry.isDirectory()) return projectFiles(path, root);
    return entry.isFile() ? [path] : [];
  });
}

/** `git grep` is fast and skips what .gitignore does. `--no-index` also covers untracked files. */
export function grepArguments(pattern: string, limit: number): string[] {
  const hidden = ["node_modules", ".git", ".weldon", ".env*"]
    .flatMap((name) => [`:(exclude,glob)**/${name}`, `:(exclude,glob)**/${name}/**`])
    .concat(`:(exclude)${TASKS_FOLDER}`);
  return [
    "grep",
    "--no-index",
    "--exclude-standard",
    "--no-color",
    "-n",
    "-z",
    "-I",
    "-E",
    `--max-count=${limit}`,
    "-e",
    pattern,
    "--",
    ".",
    ...hidden,
  ];
}

/** `path:line: content` for each match, at most `limit`. */
export function parseGrep(stdout: string, limit: number): string[] {
  return stdout
    .split("\n")
    .filter(Boolean)
    .slice(0, limit)
    .map((match) => {
      const [path, line, ...content] = match.split("\0");
      return `${path}:${line}: ${content.join("").slice(0, 200)}`;
    });
}

function search(root: string, pattern: string, limit: number): string[] {
  const { status, stdout, stderr, error } = spawnSync("git", grepArguments(pattern, limit), {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 5_000_000,
  });
  // 1 means no matches. A search too broad for the buffer still returns its first matches.
  const overflow = (error as NodeJS.ErrnoException | undefined)?.code === "ENOBUFS";
  if (!overflow && status !== 0 && status !== 1)
    throw new Error(`Search failed: ${stderr?.trim() || error?.message}`);
  return parseGrep(stdout, limit);
}

/** Resolves a path to be written, rejecting escapes and Weldon or Git state. */
function resolveWritablePath(root: string, path: string): string {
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
  const inProject = relative(base, full);
  if (
    inProject.split(sep).some((part) => [".git", ".weldon"].includes(part.toLowerCase())) ||
    isTaskPath(inProject.split(sep).join("/").toLowerCase())
  ) {
    throw new Error("Weldon and Git state cannot be edited");
  }
  return full;
}

function editFile(
  root: string,
  path: string,
  oldText: string,
  newText: string,
  allowed: string[] | undefined,
): string {
  const full = resolveWritablePath(root, path);
  if (!isFileAllowed(allowed, relative(realpathSync(root), full)))
    throw new Error(outOfScopeMessage([path], allowed!));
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
  read: (root, path) => readFileSync(resolveReadablePath(root, path), "utf8"),
  list: (root) => projectFiles(root).map((path) => relative(root, path)),
  search,
  edit: editFile,
};
