import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { STATUSES, type Status, type TaskType } from "./task.ts";

export const CONDITIONS = [
  "problem",
  "expected_outcome",
  "scope",
  "verification_plan",
  "deliverable",
  "acceptance_criteria",
  "files",
  "commits",
  "criteria_checked",
  "checks_passed",
  "approval:definition",
  "approval:result",
] as const;
export type Condition = (typeof CONDITIONS)[number];
export type Gates = Partial<Record<Status, Condition[]>>;

export interface Methodology {
  checks: Record<string, string>;
  gates: Gates;
  types: Partial<Record<TaskType, { gates?: Gates }>>;
  guidance: string;
}

export const DEFAULT_METHODOLOGY: Methodology = {
  checks: {},
  gates: {
    todo: ["problem", "expected_outcome", "scope", "acceptance_criteria", "files", "verification_plan", "approval:definition"],
    verify: ["commits"],
    done: ["criteria_checked", "checks_passed", "approval:result"],
  },
  types: { investigation: { gates: { todo: ["problem", "expected_outcome", "scope", "acceptance_criteria", "verification_plan", "approval:definition"], verify: ["deliverable"], done: ["criteria_checked", "approval:result"] } } },
  guidance: "",
};

/** A typo must not silently open a gate, so unknown names are errors. */
function validateGates(gates: Gates, source: string): void {
  for (const [status, conditions] of Object.entries(gates)) {
    if (!STATUSES.includes(status as Status)) throw new Error(`${source}: unknown state "${status}"`);
    if (!Array.isArray(conditions)) throw new Error(`${source}: gate "${status}" must be a list`);
    for (const condition of conditions) {
      if (!CONDITIONS.includes(condition)) throw new Error(`${source}: unknown condition "${condition}"`);
    }
  }
}

export function parseMethodology(text: string, source = "methodology.md"): Methodology {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`${source}: missing frontmatter`);
  const data = (parse(match[1]!) ?? {}) as Partial<Methodology>;
  if (!data.gates) throw new Error(`${source}: missing "gates"`);
  validateGates(data.gates, source);
  for (const type of Object.values(data.types ?? {})) validateGates(type?.gates ?? {}, source);
  return { checks: data.checks ?? {}, gates: data.gates, types: data.types ?? {}, guidance: match[2]!.trim() };
}

/** Project replaces user, which replaces the default. No merging. */
export function loadMethodology(projectRoot: string, home = homedir()): Methodology {
  for (const root of [projectRoot, home]) {
    const path = join(root, ".weldon", "methodology.md");
    if (existsSync(path)) return parseMethodology(readFileSync(path, "utf8"), path);
  }
  return DEFAULT_METHODOLOGY;
}
