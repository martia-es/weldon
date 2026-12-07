import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { hasSandbox, run, sandboxProfile } from "./sandbox.ts";
import { allowedFiles, fileAllowed, type Task } from "./task.ts";
import type { Workspace } from "./tools.ts";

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

function outOfScope(files: string[], allowed: string[]): string {
  return `Not in the approved files: ${files.join(", ")}. Approved: ${allowed.join(", ")}. To change them, return the task to definition.`;
}

export async function bash(workspace: Workspace, command: string, signal?: AbortSignal): Promise<string> {
  let argv = ["/bin/bash", "-c", command];
  if (hasSandbox()) argv = ["/usr/bin/sandbox-exec", "-p", sandboxProfile(workspace.root), ...argv];
  else if (!(await workspace.confirm?.(`Run without sandbox?\n${command}`))) throw new Error("The user did not allow the command");
  const { code, output } = await run(argv, workspace.root, signal);
  if (code !== 0) throw new Error(`Exit code ${code}\n${output}`);
  return output || "(no output)";
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["--literal-pathspecs", ...args], { cwd: root, stdio: ["ignore", "pipe", "pipe"] }).toString();
}

/** Files with uncommitted changes, relative to the repository root. */
export function dirtyFiles(root: string): string[] {
  try {
    return git(root, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all")
      .split("\0")
      .filter(Boolean)
      .map((entry) => entry.slice(3));
  } catch {
    return [];
  }
}

export async function gitCommit(workspace: Workspace, task: Task, message: string, signal?: AbortSignal): Promise<string> {
  const top = git(workspace.root, "rev-parse", "--show-toplevel").trim();
  const dirty = dirtyFiles(top).filter((file) => !file.split("/").some((part) => part === ".weldon" || part.startsWith(".env")));
  const files = dirty.filter((file) => !workspace.baseline.has(file));
  const skipped = dirty.filter((file) => workspace.baseline.has(file));
  const note = skipped.length ? `\nNot committed, already modified before this session: ${skipped.join(", ")}` : "";
  if (files.length === 0) throw new Error(`Nothing to commit from this session${note}`);

  // Catches what bash changed: one file outside the list rejects the whole commit.
  const allowed = allowedFiles(task.body);
  const root = realpathSync(workspace.root);
  const outside = files.filter((file) => !fileAllowed(allowed, relative(root, resolve(top, file))));
  if (outside.length) throw new Error(outOfScope(outside, allowed));

  git(top, "add", "-A", "--", ...files);
  const full = `${message.trim()}\n\nWeldon-Task: ${task.meta.id}\nWeldon-Session: ${workspace.sessionId}`;
  // Repository hooks can run project code, so the commit is sandboxed too.
  let argv = ["git", "--literal-pathspecs", "commit", "-m", full, "--", ...files];
  if (hasSandbox()) argv = ["/usr/bin/sandbox-exec", "-p", sandboxProfile(top, { allowGit: true }), ...argv];
  else if (!(await workspace.confirm?.(`Commit ${files.join(", ")}? Repository hooks will run without sandbox.`))) {
    throw new Error("The user did not allow the commit");
  }
  const { code, output } = await run(argv, top, signal);
  if (code !== 0) throw new Error(`Commit failed\n${output}`);

  const hash = git(top, "rev-parse", "HEAD").trim();
  const current = workspace.registry.load(task.meta.id);
  current.meta.commits.push(hash);
  workspace.registry.save(current);
  return `Committed ${hash.slice(0, 8)}: ${files.join(", ")}${note}`;
}
