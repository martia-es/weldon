import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { continueWhileStepLimited } from "../src/adapters/in/cli/conversation.ts";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { offerNextDecisions } from "../src/application/workflow/task-decisions.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { openQuestions, replaceSection } from "../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function setup(...answers: string[]) {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root })
      .toString()
      .trim();
  git("init", "-q");
  writeFileSync(join(root, ".gitignore"), ".weldon/\n");
  git("add", "-A");
  git("commit", "-qm", "start");
  const registry = new FileTaskRegistry(root);
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry,
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s",
    preexistingChanges: new Set(),
  };
  const task = registry.create("Greet");
  task.meta.status = "definition";
  for (const [title, content] of [
    ["Problem", "p"],
    ["Expected outcome", "o"],
    ["Scope", "s"],
    ["Acceptance criteria", "- [ ] greets"],
    ["Files", "- app.txt"],
    ["Verification plan", "v"],
  ] as const) {
    task.body = replaceSection(task.body, title, content);
  }
  registry.save(task);
  workspace.activeTaskId = task.meta.id;
  const messages: string[] = [];
  const asked: string[] = [];
  const deps = {
    workspace,
    userName: "me",
    ui: {
      print() {},
      wrap: (text: string) => text,
      choose: async <T>(question: string) => (asked.push(question), answers.shift() as T | undefined),
      input: async () => answers.shift(),
    },
    // Stands in for the agent: commits and asks for verification.
    async sendToAgent(message: string) {
      messages.push(message);
      writeFileSync(join(root, "app.txt"), `v${messages.length}\n`);
      git("add", "-A");
      git("commit", "-qm", "work");
      const current = registry.load(task.meta.id);
      current.meta.commits.push(git("rev-parse", "HEAD"));
      current.meta.status = "verify";
      registry.save(current);
      return true;
    },
    runChecks: async () => [],
  };
  return { deps, messages, asked, status: () => registry.load(task.meta.id).meta.status };
}

test("two choices take a ready definition to done, with a rejection on the way", async () => {
  const { deps, messages, status } = setup("build", "reject", "wrong greeting", "accept");
  await offerNextDecisions(deps);
  assert.equal(status(), "done");
  assert.equal(messages.length, 2);
  assert.match(messages[1]!, /wrong greeting/);
});

test("dismissing the menu changes nothing", async () => {
  const { deps, messages, asked, status } = setup();
  await offerNextDecisions(deps);
  assert.equal(status(), "definition");
  assert.deepEqual([messages.length, asked.length], [0, 1]);
});

test("questions are answered from the suggested options", async () => {
  const { deps, messages, status } = setup();
  const task = deps.workspace.registry.load(deps.workspace.activeTaskId!);
  const body = replaceSection(
    task.body,
    "Open questions",
    "- [ ] Which language?\n  - option: Spanish\n  - option: English",
  );
  deps.workspace.registry.save({ ...task, body });
  assert.deepEqual(openQuestions(body), ["Which language?"]);
  const ui = {
    ...deps.ui,
    choose: async <T>(question: string) => (question === "Which language?" ? (1 as T) : undefined),
  };
  await offerNextDecisions({ ...deps, ui, sendToAgent: async (message) => (messages.push(message), false) });
  assert.match(deps.workspace.registry.load(task.meta.id).body, /- \[x\] Which language\? → English/);
  assert.match(messages[0]!, /English/);
  assert.equal(status(), "definition");
});

test("a turn stopped by the step limit goes on only if the user says so", async () => {
  const sent: string[] = [];
  const answers = ["continue", "stop"];
  await continueWhileStepLimited("go", async (message) => (sent.push(message), true), {
    choose: async <T>() => answers.shift() as T,
  });
  assert.equal(sent.length, 2);
  assert.match(sent[1]!, /continue/);
});

test("a long diff can be read in full before accepting", async () => {
  const { deps, status } = setup("build", "full", "accept");
  const printed: string[] = [];
  deps.workspace.repository = {
    ...deps.workspace.repository,
    commitPatch: () => `${"line\n".repeat(400)}the end`,
  };
  await offerNextDecisions({ ...deps, ui: { ...deps.ui, print: (text: string) => void printed.push(text) } });
  assert.equal(status(), "done");
  assert.ok(printed.some((text) => text.includes("NOT shown")));
  assert.ok(printed.some((text) => text.endsWith("the end")));
});
