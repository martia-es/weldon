import { parse, stringify } from "yaml";
import { splitFrontmatter } from "../task/frontmatter.ts";
import { STATUSES, type Status, type TaskType } from "../task/task.ts";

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

export const DELIVERIES = ["pr", "local", "none"] as const;
export type Delivery = (typeof DELIVERIES)[number];

export const NETWORK_ACCESS = ["none", "setup", "all"] as const;
export type NetworkAccess = (typeof NETWORK_ACCESS)[number];

export const SANDBOXES = ["local", "container"] as const;
export type SandboxKind = (typeof SANDBOXES)[number];

export interface Methodology {
  checks: Record<string, string>;
  gates: Gates;
  types: Partial<Record<TaskType, { gates?: Gates }>>;
  guidance: string;
  /** What happens to accepted work. "none" builds in the project folder. Defaults to "pr". */
  delivery?: Delivery;
  /** Command that prepares a new worktree, e.g. installing dependencies. */
  setup?: string;
  /** Which sandboxed commands may reach beyond this machine. Defaults to "setup". */
  network?: NetworkAccess;
  /** Where the work of a task happens: this machine under the OS sandbox, or a container of its own. Defaults to "local". */
  sandbox?: SandboxKind;
  /** With the container, reuse the result of `setup` between tasks with the same dependencies. Defaults to true. */
  cache?: boolean;
  /** Model calls in one turn before the user is asked whether to continue. Defaults to 20. */
  max_steps?: number;
}

export const DEFAULT_METHODOLOGY: Methodology = {
  checks: {},
  gates: {
    todo: [
      "problem",
      "expected_outcome",
      "scope",
      "acceptance_criteria",
      "files",
      "verification_plan",
      "approval:definition",
    ],
    verify: ["commits"],
    done: ["criteria_checked", "checks_passed", "approval:result"],
  },
  types: {
    investigation: {
      gates: {
        todo: [
          "problem",
          "expected_outcome",
          "scope",
          "acceptance_criteria",
          "verification_plan",
          "approval:definition",
        ],
        verify: ["deliverable"],
        done: ["criteria_checked", "approval:result"],
      },
    },
  },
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

/** The optional settings must have one of the accepted values. */
function validateSettings(
  { delivery, network, max_steps, sandbox, cache }: Partial<Methodology>,
  source: string,
): void {
  if (delivery !== undefined && !DELIVERIES.includes(delivery))
    throw new Error(`${source}: unknown delivery "${delivery}"`);
  if (network !== undefined && !NETWORK_ACCESS.includes(network))
    throw new Error(`${source}: unknown network "${network}"`);
  if (sandbox !== undefined && !SANDBOXES.includes(sandbox))
    throw new Error(`${source}: unknown sandbox "${sandbox}"`);
  if (sandbox === "container" && delivery === "none")
    throw new Error(
      `${source}: the container needs a branch to bring the work out, so "delivery" cannot be "none"`,
    );
  if (cache !== undefined && typeof cache !== "boolean")
    throw new Error(`${source}: "cache" must be true or false`);
  if (max_steps !== undefined && !(Number.isInteger(max_steps) && max_steps > 0))
    throw new Error(`${source}: "max_steps" must be a positive whole number`);
}

export function parseMethodology(text: string, source = "methodology.md"): Methodology {
  const document = splitFrontmatter(text);
  if (!document) throw new Error(`${source}: missing frontmatter`);
  const data = (parse(document.yaml) ?? {}) as Partial<Methodology>;
  if (!data.gates) throw new Error(`${source}: missing "gates"`);
  validateGates(data.gates, source);
  for (const type of Object.values(data.types ?? {})) validateGates(type?.gates ?? {}, source);
  validateSettings(data, source);

  const { delivery, setup, network, max_steps, sandbox, cache } = data;
  return {
    checks: data.checks ?? {},
    gates: data.gates,
    types: data.types ?? {},
    guidance: document.body.trim(),
    ...(delivery ? { delivery } : {}),
    ...(setup ? { setup } : {}),
    ...(network ? { network } : {}),
    ...(sandbox ? { sandbox } : {}),
    ...(cache === undefined ? {} : { cache }),
    ...(max_steps ? { max_steps } : {}),
  };
}

export function serializeMethodology({
  checks,
  gates,
  types,
  guidance,
  delivery,
  setup,
  network,
  sandbox,
  cache,
  max_steps,
}: Methodology): string {
  return `---\n${stringify({ delivery, setup, network, sandbox, cache, max_steps, checks, gates, types })}---\n${guidance}\n`;
}

/**
 * The setup is written by the user and installs dependencies, so it has network unless turned off. Once the task has
 * commits it would run code the model wrote, and then it needs the same permission as any other command.
 */
export function allowsNetwork(
  { network = "setup" }: Pick<Methodology, "network">,
  untouchedSetup = false,
): boolean {
  return network === "all" || (network === "setup" && untouchedSetup);
}
