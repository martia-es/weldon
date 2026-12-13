import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Menus } from "../src/adapters/in/cli/ui/terminal.ts";
import {
  type CommandContext,
  pickCommand,
  runCommand,
} from "../src/adapters/in/cli/user-commands/slash-commands.ts";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function setup(answers: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry: new FileTaskRegistry(root),
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s1",
    preexistingChanges: new Set(),
  };
  const printed: string[] = [];
  const noted: unknown[] = [];
  const menus: Menus = {
    print: (text) => printed.push(text),
    wrap: (text) => text,
    choose: async <T>() => answers.shift() as T | undefined,
    input: async () => answers.shift(),
    search: async () => answers.shift(),
  };
  const model = {
    name: "a/one",
    provider: { stream: async function* () {} },
    available: async () => ["a/one", "b/two"],
    async use(name: string) {
      this.name = name;
    },
  };
  const context = (): CommandContext => ({
    flow: {
      workspace,
      ui: menus,
      userName: "tester",
      sendToAgent: async () => false,
      runChecks: async () => [],
    },
    session: { addMessage: (message) => noted.push(message) },
    model,
    task: workspace.activeTaskId ? workspace.registry.load(workspace.activeTaskId) : undefined,
    details: () => "steps",
  });
  return { workspace, menus, printed, noted, context, model };
}

test("a command that changes a task tells the user and the model", async () => {
  const { workspace, printed, noted, context } = setup();
  const { id } = workspace.registry.create("Login").meta;
  workspace.activeTaskId = id;
  await runCommand("/cancel not needed anymore", context());
  assert.equal(workspace.registry.load(id).meta.status, "cancelled");
  assert.deepEqual(printed, [`${id} is cancelled`]);
  assert.equal(noted.length, 1);
});

test("unknown commands and missing arguments are explained", async () => {
  const { printed, context } = setup();
  await runCommand("/nope", context());
  await runCommand("/cancel", context());
  assert.deepEqual(printed, ["Unknown command: /nope", "Usage, with an open task: /cancel <reason>"]);
  assert.equal(await runCommand("/quit", context()), "quit");
});

test("the command menu asks for what the command needs", async () => {
  const { workspace, menus } = setup(["/reject", "  wrong colour ", "/task", "T-0001", "/block", ""]);
  workspace.registry.create("Login");
  assert.equal(await pickCommand(workspace, menus), "/reject wrong colour");
  assert.equal(await pickCommand(workspace, menus), "/task T-0001");
  assert.equal(await pickCommand(workspace, menus), "");
});

test("the menu offers what makes sense now, and the help lists every command", async () => {
  const { workspace, menus, printed, context } = setup();
  let offered: string[] = [];
  await pickCommand(workspace, {
    ...menus,
    search: async (_, options) => ((offered = options.map((o) => o.value)), undefined),
  });
  assert.deepEqual(offered, ["/board", "/model", "/details", "/help", "/quit"]);
  await runCommand("/help", context());
  for (const name of [
    "/approve",
    "/reject",
    "/task",
    "/block",
    "/unblock",
    "/cancel",
    "/reopen",
    ...offered,
  ]) {
    assert.match(printed.join("\n"), new RegExp(`\n  ${name} `));
  }
});

test("/board says so when there are no tasks, and lists them otherwise", async () => {
  const { workspace, printed, context } = setup();
  await runCommand("/board", context());
  assert.deepEqual(printed, ["No tasks yet"]);
  const { id } = workspace.registry.create("Login").meta;
  printed.length = 0;
  await runCommand("/board", context());
  assert.equal(printed.length, 1);
  assert.match(printed[0]!, /BACKLOG \(1\)/);
  assert.match(printed[0]!, new RegExp(`${id}.*Login`));
  assert.ok(!printed.join("\n").includes("No tasks yet"));
});

test("the model is changed by name or from a list", async () => {
  const { model, context } = setup(["a/one"]);
  await runCommand("/model b/two", context());
  assert.equal(model.name, "b/two");
  await runCommand("/model", context());
  assert.equal(model.name, "a/one");
});
