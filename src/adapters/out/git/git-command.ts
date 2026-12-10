import { execFileSync } from "node:child_process";
export const gitCommand = (root: string, ...args: string[]) =>
  execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  }).toString();
