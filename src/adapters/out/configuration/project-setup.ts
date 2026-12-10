import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { ProjectSetup } from "../../../application/onboarding/project-setup.ts";

const optional = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

function succeeds(cwd: string, ...args: string[]): boolean {
  try {
    execFileSync("git", args, { cwd, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function projectSetup(root: string, home = homedir()): ProjectSetup {
  const paths = {
    project: join(root, ".weldon", "methodology.md"),
    personal: join(home, ".weldon", "methodology.md"),
  };
  return {
    root,
    isHome: resolve(root) === resolve(home),
    paths,
    hasMethodology: () => existsSync(paths.project),
    personalMethodology: () => optional(paths.personal),
    writeMethodology(content) {
      mkdirSync(join(root, ".weldon"), { recursive: true });
      writeFileSync(paths.project, content);
    },
    read: (name) => optional(join(root, name)),
    ignoresWeldon: () => succeeds(root, "check-ignore", "-q", ".weldon/tasks"),
    ignoreWeldon() {
      const path = join(root, ".gitignore");
      const current = optional(path) ?? "";
      writeFileSync(path, `${current}${current && !current.endsWith("\n") ? "\n" : ""}.weldon/\n`);
    },
    hasCommit: () => succeeds(root, "rev-parse", "HEAD"),
  };
}
