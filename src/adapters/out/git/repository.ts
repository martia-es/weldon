import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { CommandRunner, Repository } from "../../../ports/machine.ts";

const git = (root: string, ...args: string[]) =>
  execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  }).toString();

export function gitRepository(runner: CommandRunner): Repository {
  return {
    topFolder: (root) => git(root, "rev-parse", "--show-toplevel").trim(),
    headCommit(root) {
      try {
        return git(root, "rev-parse", "HEAD").trim();
      } catch {
        return undefined;
      }
    },
    uncommittedFiles(root) {
      try {
        return git(root, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all")
          .split("\0")
          .filter(Boolean)
          .map((entry) => entry.slice(3));
      } catch {
        return [];
      }
    },
    contentHashes(root, files) {
      if (files.length === 0) return {};
      const top = git(root, "rev-parse", "--show-toplevel").trim();
      return Object.fromEntries(
        files.flatMap((file) => {
          if (!existsSync(resolve(top, file))) return [[file, "deleted"]];
          try {
            return [[file, git(top, "hash-object", "--", file).trim()]];
          } catch {
            return [];
          }
        }),
      );
    },
    relativeToRoot: (root, top, file) => relative(realpathSync(root), resolve(top, file)),
    commit(top, files, message, options) {
      git(top, "add", "-A", "--", ...files);
      // Repository hooks can run project code, so the commit is sandboxed too.
      return runner.run({
        argv: ["git", "--literal-pathspecs", "commit", "-m", message, "--", ...files],
        cwd: top,
        ...options,
        allowGit: true,
        question: `Commit ${files.join(", ")}? Repository hooks will run without sandbox.`,
        action: "commit",
      });
    },
    commitPatch: (root, hash) => git(root, "show", "--stat", "--patch", "--format=commit %h %s", hash),
  };
}
