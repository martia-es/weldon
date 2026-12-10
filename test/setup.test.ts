import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadMethodology } from "../src/adapters/out/configuration/methodology-file.ts";
import { projectSetup } from "../src/adapters/out/configuration/project-setup.ts";
import { userSettings } from "../src/adapters/out/configuration/user-settings.ts";
import { piCatalog } from "../src/adapters/out/models/pi-ai.ts";
import { runSetup } from "../src/application/onboarding/configure-weldon.ts";
import { runInit } from "../src/application/onboarding/initialize-project.ts";
import type { SetupPrompter } from "../src/application/onboarding/setup-prompter.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

const setup = (prompt: SetupPrompter, home: string) => runSetup(prompt, userSettings(home), piCatalog(home));
const init = (prompt: SetupPrompter, root: string, home: string) => runInit(prompt, projectSetup(root, home));
const temp = () => mkdtempSync(join(tmpdir(), "weldon-"));

/** Answers in order; `undefined` takes the default. */
function scripted(...answers: unknown[]): SetupPrompter {
  const next = (fallback: unknown) => {
    assert.ok(answers.length > 0, "Unexpected question");
    return answers.shift() ?? fallback;
  };
  return {
    say() {},
    choose: async (_, options) => options[next(0) as number]!.value,
    checklist: async <T>(_: string, options: { value: T }[]) => {
      const picked = next(options.map((_, i) => i)) as number[];
      return picked.map((i) => options[i]!.value);
    },
    input: async (_, fallback = "") => next(fallback) as string,
    confirm: async (_, fallback = true) => next(fallback) as boolean,
    secret: async () => next("") as string,
  };
}

test("setup saves the model and a private key, keeping other variables", async () => {
  const home = temp();
  await setup(scripted(0, 0, "sk-test", false, 0), home);
  assert.match(
    readFileSync(join(home, ".weldon", "config.yaml"), "utf8"),
    /model: anthropic\/claude-sonnet-5-5/,
  );
  const env = join(home, ".weldon", ".env");
  writeFileSync(env, `OTHER=1\n${readFileSync(env, "utf8")}`);
  await setup(scripted(0, 1, false, "sk-new", false, 0), home);
  assert.equal(readFileSync(env, "utf8"), "OTHER=1\nANTHROPIC_API_KEY=sk-new\n");
  assert.equal(statSync(env).mode & 0o777, 0o600);
});

test("init writes the default methodology with the detected checks", async () => {
  const [root, home] = [temp(), temp()];
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  // default, keep the detected check, no custom check, deliver with a PR, ignore .weldon
  await init(scripted(0, undefined, false, 0, true), root, home);
  assert.deepEqual(loadMethodology(root, home), {
    ...DEFAULT_METHODOLOGY,
    checks: { test: "npm run test" },
    delivery: "pr",
  });
  assert.equal(readFileSync(join(root, ".gitignore"), "utf8"), ".weldon/\n");
});

test("init copies the personal methodology untouched when it has checks", async () => {
  const [root, home] = [temp(), temp()];
  await setup(scripted(0, 0, "sk-test", false, 1, [1, 2, 3, 4, 5], "Be brief."), home);
  const personal = join(home, ".weldon", "methodology.md");
  const content = readFileSync(personal, "utf8").replace(
    "checks: {}",
    "# mine\ndelivery: local\nchecks: { test: make test }",
  );
  writeFileSync(personal, content);
  await init(scripted(1, false), root, home);
  assert.equal(readFileSync(join(root, ".weldon", "methodology.md"), "utf8"), content);
  assert.ok(!loadMethodology(root, home).gates.todo!.includes("problem"));
});

test("a new methodology cannot drop approvals or the file list", async () => {
  const [root, home] = [temp(), temp()];
  // nothing ticked, no guidance, no .gitignore
  await init(scripted(1, [], "", 2, false), root, home);
  assert.deepEqual(loadMethodology(root, home).gates, {
    todo: ["acceptance_criteria", "files", "approval:definition"],
    verify: [],
    done: ["criteria_checked", "approval:result"],
  });
});
