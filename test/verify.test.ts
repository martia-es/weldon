import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { hasSandbox } from "../src/adapters/out/sandbox/sandbox-profile.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { acceptResult, rejectResult, runChecks, taskDiff } from "../src/application/workflow/task-review.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { replaceSection } from "../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function setup(command: string) {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root }).toString().trim();
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(root, "app.txt"), "hello\n");
  writeFileSync(join(root, ".gitignore"), ".weldon/\n");
  git("add", "-A");
  git("commit", "-qm", "Add greeting");
  const registry = new FileTaskRegistry(root);
  const task = registry.create("Greeting");
  task.meta.status = "verify";
  task.meta.commits = [git("rev-parse", "HEAD")];
  task.body = replaceSection(task.body, "Acceptance criteria", "- [ ] Says hello.");
  registry.save(task);
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry,
    sessionId: "s1",
    preexistingChanges: new Set(),
    methodology: { ...DEFAULT_METHODOLOGY, checks: { test: command } },
  };
  return { root, git, registry, workspace };
}

const skip = { skip: !hasSandbox() };

test("passing checks and acceptance move the task to done", skip, async () => {
  const { registry, workspace } = setup("grep -q hello app.txt");
  assert.deepEqual(
    (await runChecks(workspace, "T-0001")).map((c) => c.passed),
    [true],
  );
  assert.match(taskDiff(workspace, registry.load("T-0001")), /Add greeting/);
  assert.ok(acceptResult(workspace, "T-0001", "human").ok);
  const done = registry.load("T-0001");
  assert.equal(done.meta.status, "done");
  assert.match(done.body, /- \[x\] Says hello/);
  assert.equal(done.meta.verifications[0]!.exit_code, 0);
});

test("a failed check blocks completion and rejecting returns it to in progress", skip, async () => {
  const { registry, workspace } = setup("exit 1");
  assert.deepEqual(
    (await runChecks(workspace, "T-0001")).map((c) => c.passed),
    [false],
  );
  const result = acceptResult(workspace, "T-0001", "human");
  assert.ok(!result.ok);
  assert.equal(registry.load("T-0001").meta.status, "verify");
  assert.equal(registry.load("T-0001").meta.approvals.length, 0);
  assert.equal(rejectResult(workspace, "T-0001", "Tests fail").meta.status, "in_progress");
  assert.match(registry.load("T-0001").body, /result rejected: Tests fail/);
});

test("uncommitted changes and new commits invalidate verification", skip, async () => {
  const { root, git, workspace } = setup("true");
  await runChecks(workspace, "T-0001");
  writeFileSync(join(root, "app.txt"), "changed\n");
  await assert.rejects(runChecks(workspace, "T-0001"), /app\.txt/);
  git("commit", "-qam", "Change");
  const result = acceptResult(workspace, "T-0001", "human");
  assert.ok(!result.ok && result.reasons.join().includes("Checks not passed"));
});
