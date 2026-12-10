import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_METHODOLOGY,
  type Methodology,
  parseMethodology,
} from "../../../domain/workflow/methodology.ts";

/** Project replaces user, which replaces the default. No merging. */
export function loadMethodology(projectRoot: string, home = homedir()): Methodology {
  for (const root of [projectRoot, home]) {
    const path = join(root, ".weldon", "methodology.md");
    if (existsSync(path)) return parseMethodology(readFileSync(path, "utf8"), path);
  }
  return DEFAULT_METHODOLOGY;
}
