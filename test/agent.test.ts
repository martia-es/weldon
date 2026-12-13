import assert from "node:assert/strict";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createModels } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { piProvider } from "../src/adapters/out/models/pi-ai.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { runTurn } from "../src/application/agent/agent-loop.ts";
import { Session } from "../src/application/agent/session.ts";
import { runTool } from "../src/application/agent/tools/tool-registry.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry: new FileTaskRegistry(root),
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s1",
    preexistingChanges: new Set(),
  };
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const session = new Session();
  const run = (signal = new AbortController().signal) =>
    runTurn("I need password recovery", {
      provider: piProvider(models, faux.getModel()),
      workspace,
      session,
      signal,
    });
  const results = () => session.messages.filter((m) => m.role === "toolResult");
  return { root, workspace, faux, session, run, results };
}

const calls = (...list: ReturnType<typeof fauxToolCall>[]) =>
  fauxAssistantMessage(list, { stopReason: "toolUse" });

test("a need is captured, defined and kept out of todo without approval", async () => {
  const { workspace, faux, run, results } = setup();
  faux.setResponses([
    calls(fauxToolCall("create_task", { title: "Recovery", type: "feature" })),
    calls(fauxToolCall("request_transition", { to: "definition" })),
    calls(fauxToolCall("update_task", { section: "Problem", content: "Users lose access." })),
    calls(fauxToolCall("request_transition", { to: "todo" })),
    fauxAssistantMessage("Email or SMS?"),
  ]);
  await run();
  const task = workspace.registry.load("T-0001");
  assert.equal(task.meta.status, "definition");
  assert.deepEqual(task.meta.sessions, ["s1"]);
  assert.match(task.body, /## Problem\nUsers lose access\./);
  assert.deepEqual(
    results().map((r) => r.isError),
    [false, false, false, true],
  );
});

test("tools outside the allowed list are rejected", async () => {
  const { faux, run, results } = setup();
  faux.setResponses([
    calls(
      fauxToolCall("update_task", { section: "Problem", content: "x" }),
      fauxToolCall("bash", { command: "ls" }),
    ),
    fauxAssistantMessage("ok"),
  ]);
  await run();
  assert.deepEqual(
    results().map((r) => r.isError),
    [true, true],
  );
});

test("the agent blocks a task to do another first, and cancels only if the user confirms", async () => {
  const { workspace } = setup();
  await runTool(workspace, "create_task", { title: "Recovery", type: "feature" });
  await runTool(workspace, "request_transition", { to: "definition" });
  await runTool(workspace, "block_task", { reason: "needs email", unblock_when: "email works" });
  assert.match(await runTool(workspace, "create_task", { title: "Email", type: "feature" }), /now active/);
  await runTool(workspace, "unblock_task", { id: "T-0001" });
  workspace.confirm = async () => false;
  await assert.rejects(runTool(workspace, "cancel_task", { id: "T-0002", reason: "x" }), /did not allow/);
  workspace.confirm = async () => true;
  await runTool(workspace, "cancel_task", { id: "T-0002", reason: "x" });
  assert.equal(workspace.activeTaskId, undefined);
  assert.match(await runTool(workspace, "reopen_task", { id: "T-0002", reason: "y" }), /now active/);
});

test("truncated tool calls are not executed", async () => {
  const { workspace, faux, run, results } = setup();
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall("create_task", { title: "Rec", type: "feature" })], {
      stopReason: "length",
    }),
    fauxAssistantMessage("ok"),
  ]);
  await run();
  assert.equal(workspace.registry.list().length, 0);
  assert.equal(results().length, 1);
});

test("update_task cannot forge history and reads stay inside the project", async () => {
  const { root, workspace } = setup();
  await runTool(workspace, "create_task", { title: "Recovery", type: "feature" });
  await runTool(workspace, "request_transition", { to: "definition" });
  await assert.rejects(
    runTool(workspace, "update_task", { section: "History", content: "x" }),
    /cannot be changed/,
  );
  await assert.rejects(
    runTool(workspace, "update_task", { section: "Scope", content: "a\n## History\nb" }),
    /headings/,
  );
  await assert.rejects(
    runTool(workspace, "update_task", { section: "Acceptance criteria", content: "- Links expire." }),
    /- \[ \]/,
  );
  await runTool(workspace, "update_task", { section: "Acceptance criteria", content: "- [ ] Links expire." });
  symlinkSync("/etc/hosts", join(root, "link"));
  await assert.rejects(runTool(workspace, "read_file", { path: "link" }), /outside/);
});

test("the model receives the project conventions, and usage is added up", async () => {
  const { root, faux, session, run } = setup();
  writeFileSync(join(root, "CLAUDE.md"), "Use tabs.");
  writeFileSync(join(root, "AGENTS.md"), "Use spaces.");
  let system = "";
  faux.setResponses([(context) => ((system = JSON.stringify(context)), fauxAssistantMessage("ok"))]);
  await run();
  assert.match(system, /From AGENTS\.md/);
  assert.doesNotMatch(system, /Use tabs/);
  assert.ok(session.totalUsage().tokens > 0);
});
