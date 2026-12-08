// `weldon init`: gives a project its own methodology file.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { DEFAULT_METHODOLOGY, parseMethodology, type Condition, type Delivery, type Gates, type Methodology } from "../../../core/workflow/methodology.ts";
import type { Prompter } from "../ui/prompt.ts";

export function serializeMethodology({ checks, gates, types, guidance, delivery, setup }: Methodology): string {
  return `---\n${stringify({ delivery, setup, checks, gates, types })}---\n${guidance}\n`;
}

// Only these can be turned off. Without a file list any file may be edited, and without
// approvals the agent could move its own work to Done.
const OPTIONAL: { value: Condition; label: string; hint: string }[] = [
  { value: "problem", label: "Problem statement", hint: "why the change is needed" },
  { value: "expected_outcome", label: "Expected outcome", hint: "what is true once it is done" },
  { value: "scope", label: "Scope", hint: "what is in and what is out" },
  { value: "verification_plan", label: "Verification plan", hint: "how you will know it works" },
  { value: "commits", label: "A commit before verifying", hint: "the change is saved in Git" },
  { value: "checks_passed", label: "Passing checks before Done", hint: "tests, lint..." },
];

export async function buildMethodology(prompt: Prompter): Promise<Methodology> {
  prompt.say("\nA methodology lists what a task needs before it can move forward.");
  prompt.say("Always required: acceptance criteria, the list of files the agent may change,");
  prompt.say("your approval of the definition, and your approval of the result.\n");
  const kept = await prompt.checklist("What else should a task require? Untick what you do not want.", OPTIONAL);
  const skipped = new Set(OPTIONAL.map((o) => o.value).filter((condition) => !kept.includes(condition)));
  const filter = (gates: Gates): Gates =>
    Object.fromEntries(Object.entries(gates).map(([status, list]) => [status, list.filter((c) => !skipped.has(c))]));
  const guidance = await prompt.input("\nInstructions the agent should always follow, in one line (Enter to skip)");
  return {
    checks: {},
    gates: filter(DEFAULT_METHODOLOGY.gates),
    types: { investigation: { gates: filter(DEFAULT_METHODOLOGY.types.investigation!.gates!) } },
    guidance,
  };
}

/** Check commands the project already declares. */
export function detectChecks(root: string): Record<string, string> {
  try {
    const { scripts = {} } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const found = ["typecheck", "lint", "test"].filter((name) => scripts[name] && !scripts[name].includes("no test specified"));
    return Object.fromEntries(found.map((name) => [name, `npm run ${name}`]));
  } catch {
    return {};
  }
}

async function askChecks(prompt: Prompter, root: string): Promise<Record<string, string>> {
  prompt.say("\nChecks are commands Weldon runs before you accept a result. A failing check blocks Done.");
  const found = Object.entries(detectChecks(root));
  const checks: Record<string, string> = Object.fromEntries(
    found.length ? await prompt.checklist("Which of these project commands should be checks?", found.map((entry) => ({ value: entry, label: entry[1] }))) : [],
  );
  while (await prompt.confirm("Add a check command of your own?", false)) {
    const command = await prompt.input("Command, e.g. pytest");
    if (!command) continue;
    let name = command.split(/\s+/)[0]!;
    while (name in checks) name += "-2";
    checks[name] = command;
  }
  if (Object.keys(checks).length === 0) prompt.say("No checks: nothing will be executed during verification.");
  return checks;
}

const INSTALL: [string, string][] = [
  ["package-lock.json", "npm ci"],
  ["pnpm-lock.yaml", "pnpm install --frozen-lockfile"],
  ["yarn.lock", "yarn install --frozen-lockfile"],
  ["uv.lock", "uv sync"],
];

async function askDelivery(prompt: Prompter, root: string): Promise<Pick<Methodology, "delivery" | "setup">> {
  const delivery = await prompt.choose<Delivery>("How should each task be built and delivered?", [
    { value: "pr", label: "Own worktree, then push and open a PR", hint: "needs a Git remote and the gh CLI" },
    { value: "local", label: "Own worktree, keep the branch", hint: "you merge it yourself" },
    { value: "none", label: "In this folder", hint: "no branch; uncommitted work of yours can block commits" },
  ]);
  const install = INSTALL.find(([lock]) => existsSync(join(root, lock)))?.[1];
  const prepare = delivery !== "none" && install && (await prompt.confirm(`A new worktree has no dependencies. Run "${install}" in each one?`));
  return { delivery, ...(prepare ? { setup: install } : {}) };
}

function ignoresWeldon(root: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", ".weldon/tasks"], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function hasCommit(root: string): boolean {
  try {
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export async function runInit(prompt: Prompter, root: string, home = homedir()): Promise<void> {
  // There, the project file would be the personal one.
  if (resolve(root) === resolve(home)) throw new Error("Run weldon init inside a project folder, not your home folder");
  const target = join(root, ".weldon", "methodology.md");
  prompt.say(`Setting up Weldon in ${root}`);
  if (existsSync(target) && !(await prompt.confirm(`\n${target} already exists. Replace it?`, false))) {
    prompt.say("Nothing changed.");
    return;
  }

  const personal = join(home, ".weldon", "methodology.md");
  const options = [
    { value: "default", label: "Weldon default", hint: "Full definition, your approval before coding and before Done. Good starting point." },
    ...(existsSync(personal) ? [{ value: "personal", label: "Your personal methodology", hint: `Copied from ${personal}` }] : []),
    { value: "new", label: "Create a new one", hint: "Answer a few yes/no questions." },
  ];
  if (!existsSync(personal)) prompt.say(`\nYou have no personal methodology yet. "weldon setup" can create one.`);
  const source = await prompt.choose("Which methodology should this project use?", options);

  const copied = source === "personal" ? readFileSync(personal, "utf8") : undefined;
  const methodology =
    copied !== undefined ? parseMethodology(copied, personal) : source === "new" ? await buildMethodology(prompt) : DEFAULT_METHODOLOGY;
  const needsChecks = Object.values({ base: { gates: methodology.gates }, ...methodology.types }).some((t) =>
    t?.gates?.done?.includes("checks_passed"),
  );
  const declared = Object.keys(methodology.checks).length > 0;
  if (declared) prompt.say(`\nChecks already defined: ${Object.values(methodology.checks).join(", ")}`);
  const checks = !declared && needsChecks ? await askChecks(prompt, root) : methodology.checks;
  const delivery = methodology.delivery ? {} : await askDelivery(prompt, root);
  // An untouched copy keeps the comments of the personal file.
  const untouched = checks === methodology.checks && methodology.delivery;
  const content = copied !== undefined && untouched ? copied : serializeMethodology({ ...methodology, ...delivery, checks });

  mkdirSync(join(root, ".weldon"), { recursive: true });
  writeFileSync(target, content);
  prompt.say(`\nWrote ${target}. Edit it at any time.`);

  if (!ignoresWeldon(root)) {
    prompt.say("\n.weldon/ holds the methodology and your tasks.");
    if (await prompt.confirm("Keep it out of Git (add it to .gitignore)?")) {
      const path = join(root, ".gitignore");
      const current = existsSync(path) ? readFileSync(path, "utf8") : "";
      writeFileSync(path, `${current}${current && !current.endsWith("\n") ? "\n" : ""}.weldon/\n`);
    }
  }
  if (!hasCommit(root)) prompt.say('\nWeldon needs a Git repository with a commit: git init && git commit --allow-empty -m "Initial commit"');
  prompt.say('\nDone. Run "weldon" and describe what you need.');
}
