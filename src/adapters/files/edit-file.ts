import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { fileAllowed, outOfScope } from "../../core/task/task.ts";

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

export function editFile(root: string, path: string, oldText: string, newText: string, allowed: string[] = []): string {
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
