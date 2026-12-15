import { posix } from "node:path";
import type { GitRepository } from "../../../ports/git-repository.ts";
import type { CommandExecutor } from "../../../ports/process-executor.ts";
import { type Engine, succeed } from "./engine.ts";

/** Files with uncommitted changes in the task's container. */
export function uncommittedInContainer(engine: Engine, name: string, root: string): string[] {
  const result = engine.call([
    ...["exec", "-w", root, name, "git", "--literal-pathspecs", "status", "--porcelain", "-z"],
    ...["--no-renames", "--untracked-files=all"],
  ]);
  if (result.code !== 0) return [];
  return result.stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => entry.slice(3));
}

/** Git inside the task's container. Commits go through the runner, so their hooks run there too. */
export function containerRepository(engine: Engine, name: string, runner: CommandExecutor): GitRepository {
  const git = (root: string, ...args: string[]) =>
    engine.call(["exec", "-w", root, name, "git", "--literal-pathspecs", ...args]);
  return {
    topFolder: (root) => succeed(git(root, "rev-parse", "--show-toplevel"), "Finding the repository"),
    headCommit(root) {
      const result = git(root, "rev-parse", "HEAD");
      return result.code === 0 ? result.stdout.trim() : undefined;
    },
    uncommittedFiles: (root) => uncommittedInContainer(engine, name, root),
    contentHashes(root, files) {
      if (files.length === 0) return {};
      const script = `for f in "$@"; do if [ -e "$f" ]; then h=$(git hash-object -- "$f") && printf '%s\\0%s\\0' "$f" "$h"; else printf '%s\\0deleted\\0' "$f"; fi; done`;
      const top = succeed(git(root, "rev-parse", "--show-toplevel"), "Finding the repository");
      const out = succeed(
        engine.call(["exec", "-w", top, name, "sh", "-c", script, "sh", ...files]),
        "Fingerprinting files",
      );
      const parts = out.split("\0");
      return Object.fromEntries(
        Array.from({ length: Math.floor(parts.length / 2) }, (_, i) => [parts[2 * i]!, parts[2 * i + 1]!]),
      );
    },
    relativeToRoot: (root, top, file) => posix.relative(root, posix.resolve(top, file)),
    async commit(top, files, message, options) {
      succeed(git(top, "add", "-A", "--", ...files), "Staging files");
      return runner.run({
        argv: ["git", "--literal-pathspecs", "commit", "-m", message, "--", ...files],
        cwd: top,
        ...options,
        allowGit: true,
        question: "",
        action: "commit",
      });
    },
    commitPatch: (root, hash) =>
      succeed(git(root, "show", "--stat", "--patch", "--format=commit %h %s", hash), "Reading the commit"),
  };
}
