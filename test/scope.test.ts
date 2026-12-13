import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { hasSandbox } from "../src/adapters/out/sandbox/sandbox-profile.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { runTool } from "../src/application/agent/tools/tool-registry.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { assumptions } from "../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";
import { approve } from "../src/domain/workflow/transitions.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const registry = new FileTaskRegistry(root);
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry,
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s1",
    preexistingChanges: new Set(),
    turnNumber: 1,
  };
  const call = (name: string, args: Record<string, unknown>) => runTool(workspace, name, args);
  const approveNow = () =>
    approve(registry.load("T-0001"), "definition", "human", { methodology: DEFAULT_METHODOLOGY });
  return { root, registry, workspace, call, approveNow };
}

test("a definition with an unanswered question cannot be approved", async () => {
  const { workspace, call, approveNow } = setup();
  await call("create_task", { title: "Greeting", type: "feature" });
  await call("request_transition", { to: "definition" });
  await call("ask_question", { question: "Do spaces count as empty?" });
  assert.throws(approveNow, /spaces count/);
  await assert.rejects(call("answer_question", { number: 1, answer: "Yes" }), /not replied/);
  await assert.rejects(call("update_task", { section: "Open questions", content: "" }), /cannot be changed/);
  workspace.turnNumber = 2;
  await call("answer_question", { number: 1, answer: "No" });
  assert.doesNotThrow(approveNow);
});

test("only the approved files can be edited or committed", async () => {
  const { root, registry, call } = setup();
  await call("create_task", { title: "Greeting", type: "feature" });
  await call("request_transition", { to: "definition" });
  await call("update_task", { section: "Files", content: "- src/\n- `README.md`" });
  const task = registry.load("T-0001");
  task.meta.status = "in_progress";
  registry.save(task);
  await assert.rejects(
    call("edit_file", { path: "other.js", old_text: "", new_text: "x" }),
    /approved files/,
  );
  await assert.rejects(
    call("edit_file", { path: "src/../other.js", old_text: "", new_text: "x" }),
    /approved files/,
  );
  await assert.rejects(call("update_task", { section: "Files", content: "- other.js" }), /cannot be changed/);
  await call("edit_file", { path: "src/a.js", old_text: "", new_text: "x" });
  writeFileSync(join(root, "other.js"), "written by a command");
  await assert.rejects(call("git_commit", { message: "Change" }), /other\.js/);
});

test("an investigation without listed files cannot change the project", async () => {
  const { root, registry, call } = setup();
  await call("create_task", { title: "Why does login fail", type: "investigation" });
  const task = registry.load("T-0001");
  task.meta.status = "in_progress";
  registry.save(task);
  await assert.rejects(call("edit_file", { path: "a.js", old_text: "", new_text: "x" }), /lists no files/);
  if (hasSandbox()) {
    await assert.rejects(call("bash", { command: "echo x > a.js" }));
    assert.ok(!existsSync(join(root, "a.js")));
    assert.match(await call("bash", { command: "echo ok" }), /ok/);
  }
  writeFileSync(join(root, "b.js"), "x");
  await assert.rejects(call("git_commit", { message: "Change" }), /lists no files/);
});

test("assumptions are listed for the human", () => {
  assert.deepEqual(assumptions("## Decisions\n- Assumed: spaces are not empty.\n- Email only.\n"), [
    "spaces are not empty.",
  ]);
});
