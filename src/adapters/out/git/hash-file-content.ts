import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { gitCommand } from "./git-command.ts";
export function hashFileContent(root: string, files: string[]): Record<string, string> {
  if (files.length === 0) return {};
  const top = gitCommand(root, "rev-parse", "--show-toplevel").trim();
  return Object.fromEntries(
    files.flatMap((file) => {
      if (!existsSync(resolve(top, file))) return [[file, "deleted"]];
      try {
        return [[file, gitCommand(top, "hash-object", "--", file).trim()]];
      } catch {
        return [];
      }
    }),
  );
}
