import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FileTaskRegistry } from "../src/adapters/out/storage/task-files.ts";
import type { Status, Task } from "../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY, parseMethodology } from "../src/domain/workflow/methodology.ts";
import {
  approve,
  cancelTask,
  reopenTask,
  setBlocked,
  type TransitionContext,
  transition,
} from "../src/domain/workflow/transitions.ts";

const context: TransitionContext = {
  methodology: { ...DEFAULT_METHODOLOGY, checks: { test: "npm test" } },
  revision: "abc",
};

const newRegistry = () => new FileTaskRegistry(mkdtempSync(join(tmpdir(), "weldon-")));

function define(task: Task): Task {
  const body = task.body
    .replace("## Problem\n", "## Problem\nUsers lose access.\n")
    .replace("## Expected outcome\n", "## Expected outcome\nThey recover it.\n")
    .replace("## Scope\n", "## Scope\nEmail only.\n")
    .replace("## Acceptance criteria\n", "## Acceptance criteria\n- [ ] Expired links are rejected.\n")
    .replace("## Files\n", "## Files\n- src/\n")
    .replace("## Verification plan\n", "## Verification plan\nIntegration tests.\n");
  return { ...task, body };
}

function move(task: Task, to: Status, ctx = context): Task {
  const result = transition(task, to, ctx);
  assert.ok(result.ok, result.ok ? "" : result.reasons.join("; "));
  return result.task;
}

const ready = () =>
  approve(define(move(newRegistry().create("Recovery"), "definition")), "definition", "human", context);

test("an undefined task stays in definition and lists every missing condition", () => {
  const task = move(newRegistry().create("Recovery"), "definition");
  const result = transition(task, "todo", context);
  assert.ok(!result.ok);
  assert.equal(result.reasons.length, 7);
  assert.ok(!transition(task, "in_progress", context).ok);
});

test("editing the definition after approval prevents starting work", () => {
  const task = move(ready(), "todo");
  const edited = { ...task, body: task.body.replace("Email only.", "Email and SMS.") };
  assert.ok(!transition(edited, "in_progress", context).ok);
  assert.ok(transition(task, "in_progress", context).ok);
});

test("returning to definition invalidates the approval", () => {
  const task = move(move(ready(), "todo"), "definition");
  assert.ok(!transition(task, "todo", context).ok);
});

test("done requires checked criteria, passing checks and approval on the current revision", () => {
  let task = move(move(ready(), "todo"), "in_progress");
  task.meta.commits.push("abc");
  task = move(task, "verify");
  task.body = task.body.replace("- [ ]", "- [x]");
  const run = { check: "test", command: "npm test", revision: "abc", at: "2026-12-07T10:00:00Z" };
  task.meta.verifications.push({ ...run, exit_code: 1 });
  task = approve(task, "result", "human", context);
  assert.ok(!transition(task, "done", context).ok, "failed check");
  task.meta.verifications.push({ ...run, exit_code: 0 });
  assert.ok(!transition(task, "done", { ...context, revision: "def" }).ok, "stale revision");
  assert.equal(move(task, "done").meta.status, "done");
});

test("a blocked task cannot move", () => {
  const task = setBlocked(ready(), { reason: "no email provider", unblock_when: "configured" });
  assert.ok(!transition(task, "todo", context).ok);
  assert.ok(transition(setBlocked(task, null), "todo", context).ok);
});

test("state survives reloading, done tasks are archived and ids are not reused", () => {
  const registry = newRegistry();
  const task = registry.create("First");
  registry.save({ ...task, meta: { ...task.meta, status: "done" } });
  assert.equal(registry.list().length, 0);
  assert.equal(registry.list(true).length, 1);
  assert.equal(registry.load("T-0001").meta.title, "First");
  assert.equal(registry.create("Second").meta.id, "T-0002");
});

test("a cancelled task leaves the board and can be reopened", () => {
  const registry = newRegistry();
  registry.save(cancelTask(registry.create("Dropped"), "not needed"));
  assert.equal(registry.list().length, 0);
  registry.save(reopenTask(registry.load("T-0001"), "needed after all"));
  assert.equal(registry.list()[0]!.meta.status, "definition");
});

test("reopening a delivered task needs a new approval and new commits", () => {
  const done = move(ready(), "todo");
  done.meta.status = "done";
  done.meta.commits.push("abc");
  done.meta.branch = "weldon/T-0001-recovery";
  const task = reopenTask(done, "a bug");
  assert.equal(task.meta.branch, undefined);
  assert.ok(!transition(task, "todo", context).ok, "old approval");
  const building = { ...task, meta: { ...task.meta, status: "in_progress" as const } };
  assert.ok(!transition(building, "verify", context).ok, "old commit");
  building.meta.commits.push("def");
  assert.ok(transition(building, "verify", context).ok);
});

test("a misspelled condition is rejected", () => {
  assert.throws(() => parseMethodology("---\ngates:\n  todo: [scpoe]\n---\n"), /unknown condition/);
});
