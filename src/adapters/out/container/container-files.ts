import { posix } from "node:path";
import { isFileAllowed, isTaskPath, outOfScopeMessage } from "../../../domain/task/task.ts";
import type { ProjectFiles } from "../../../ports/project-files.ts";
import { grepArguments, parseGrep } from "../files/local-project-files.ts";
import { type Engine, succeed } from "./engine.ts";

/** The deepest folder that exists, as the container really sees it, and what is missing after it. */
const RESOLVE = `p="$1"; m=""; while [ ! -e "$p" ] && [ ! -L "$p" ]; do m="$(basename "$p")/$m"; p="$(dirname "$p")"; done; printf '%s\\n%s' "$(realpath "$p")" "$m"`;

/** The project's files, read and written inside the task's container. The paths are checked here, as on disk. */
export function containerFiles(engine: Engine, name: string): ProjectFiles {
  const run = (root: string, argv: string[], input?: string) =>
    engine.call(["exec", "-i", "-w", root, name, ...argv], input);

  /** Where a path really is inside the container, which must be within `root`. */
  function resolve(root: string, path: string): string {
    const base = succeed(run(root, ["realpath", root]), "Reading the project");
    const asked = posix.resolve(base, path);
    const result = run(root, ["sh", "-c", RESOLVE, "sh", asked]);
    if (result.code !== 0) throw new Error("Path is outside the project");
    const [existing = "", missing = ""] = result.stdout.split("\n");
    const full = posix.join(existing, missing);
    if (full !== base && !full.startsWith(`${base}/`)) throw new Error("Path is outside the project");
    return full;
  }

  return {
    read(root, path) {
      const full = resolve(root, path);
      if (posix.basename(full).startsWith(".env")) throw new Error("Environment files are not readable");
      const result = run(root, ["cat", "--", full]);
      if (result.code !== 0) throw new Error(`Cannot read ${path}: ${result.stderr.trim()}`);
      return result.stdout;
    },
    list(root) {
      const found = succeed(
        run(root, [
          ...["find", ".", "(", "-name", "node_modules", "-o", "-name", ".git", "-o", "-name", ".weldon"],
          ...["-o", "-name", ".env*", ")", "-prune", "-o", "-type", "f", "-print"],
        ]),
        "Listing files",
      );
      return found
        .split("\n")
        .filter(Boolean)
        .map((file) => file.replace(/^\.\//, ""))
        .filter((file) => !isTaskPath(file));
    },
    search(root, pattern, limit) {
      const { code, stdout, stderr } = run(root, [
        "git",
        "--literal-pathspecs",
        ...grepArguments(pattern, limit),
      ]);
      if (code !== 0 && code !== 1) throw new Error(`Search failed: ${stderr.trim()}`);
      return parseGrep(stdout, limit);
    },
    edit(root, path, oldText, newText, allowed) {
      const full = resolve(root, path);
      const base = succeed(run(root, ["realpath", root]), "Reading the project");
      const inProject = posix.relative(base, full);
      if (
        inProject.split("/").some((part) => [".git", ".weldon"].includes(part.toLowerCase())) ||
        isTaskPath(inProject.toLowerCase())
      )
        throw new Error("Weldon and Git state cannot be edited");
      if (!isFileAllowed(allowed, inProject)) throw new Error(outOfScopeMessage([path], allowed!));
      const write = (content: string) =>
        succeed(
          run(root, ["sh", "-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", full], content),
          `Writing ${path}`,
        );
      if (!oldText) {
        if (run(root, ["test", "-e", full]).code === 0)
          throw new Error("File exists; provide old_text to change it");
        write(newText);
        return `Created ${path}`;
      }
      const content = succeed(run(root, ["cat", "--", full]), `Reading ${path}`);
      const parts = content.split(oldText);
      if (parts.length !== 2)
        throw new Error(`old_text must appear exactly once (found ${parts.length - 1})`);
      write(parts.join(newText));
      return `Edited ${path}`;
    },
  };
}
