import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { createIsolation } from "../src/adapters/out/git/worktree.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { runTool } from "../src/application/agent/tools/tool-registry.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function setup() {
  const root = join(mkdtempSync(join(tmpdir(), "weldon-")), "app");
  mkdirSync(root);
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@t");
  writeFileSync(join(root, ".gitignore"), ".weldon/\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  // Uncommitted work in the project must not matter to the task.
  writeFileSync(join(root, "wip.txt"), "mine");
  const registry = new FileTaskRegistry(root);
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry,
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s",
    preexistingChanges: new Set(["wip.txt"]),
  };
  const task = registry.create("Añadir versión");
  workspace.activeTaskId = task.meta.id;
  return { root, git, registry, workspace, id: task.meta.id };
}

test("a task is built in its own worktree and its branch survives delivery", async () => {
  const { root, git, registry, workspace, id } = setup();
  const trees = createIsolation(workspace, root, "local");
  await trees.createWorktree(id);
  const folder = workspace.root;
  assert.equal(registry.load(id).meta.branch, "weldon/T-0001-anadir-version");
  assert.equal(git(folder, "branch", "--show-current"), "weldon/T-0001-anadir-version");
  assert.ok(!existsSync(join(folder, "wip.txt")));
  writeFileSync(join(folder, "app.txt"), "work");
  git(folder, "add", "-A");
  git(folder, "commit", "-qm", "work");

  assert.match(trees.deliver(id), /git merge weldon\/T-0001[\s\S]*Removed/);
  assert.equal(workspace.root, root);
  assert.ok(!existsSync(folder));
  assert.equal(git(root, "show", "weldon/T-0001-anadir-version:app.txt"), "work");
});

test("pushes to the remote, and keeps the worktree when the PR cannot be opened", async () => {
  const { root, git, workspace, id } = setup();
  const remote = mkdtempSync(join(tmpdir(), "weldon-remote-"));
  git(remote, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", remote);
  const trees = createIsolation(workspace, root, "pr");
  await trees.createWorktree(id);
  const folder = workspace.root;
  // A local bare repository is not a GitHub one, so `gh` fails after the push.
  assert.match(trees.deliver(id), /Could not publish[\s\S]*kept/);
  assert.match(git(remote, "branch"), /weldon\/T-0001/);
  assert.ok(existsSync(folder));
});

test("uncommitted work keeps the worktree", async () => {
  const { root, workspace, id } = setup();
  const trees = createIsolation(workspace, root, "local");
  await trees.createWorktree(id);
  writeFileSync(join(workspace.root, "app.txt"), "unfinished");
  assert.match(trees.deliver(id), /Kept/);
});

test("cancelling removes a clean worktree and keeps the branch", async () => {
  const { root, git, workspace, id } = setup();
  await createIsolation(workspace, root, "local").createWorktree(id);
  const folder = workspace.root;
  await runTool({ ...workspace, confirm: async () => true, root: folder }, "cancel_task", {
    id,
    reason: "x",
  });
  assert.ok(!existsSync(folder));
  assert.match(git(root, "branch"), /weldon\/T-0001/);
});

test("the agent commits in the worktree under the sandbox, not in the project", async () => {
  const { root, git, registry, workspace, id } = setup();
  await createIsolation(workspace, root, "local").createWorktree(id);
  const task = registry.load(id);
  task.meta.status = "in_progress";
  registry.save(task);
  await runTool(workspace, "bash", { command: "echo hi > app.txt" });
  assert.match(await runTool(workspace, "git_commit", { message: "work" }), /Committed/);
  assert.equal(git(workspace.root, "log", "-1", "--format=%s"), "work");
  assert.equal(git(root, "log", "-1", "--format=%s"), "start");
});

test("the setup may use the network until the task has commits, and the model's commands may not", async () => {
  const { root, registry, workspace, id } = setup();
  const asked: [string, boolean | undefined][] = [];
  workspace.runner = {
    run: async ({ action, allowNetwork }) => (asked.push([action, allowNetwork]), { code: 0, output: "" }),
  };
  workspace.methodology = { ...DEFAULT_METHODOLOGY, setup: "npm ci" };
  const trees = createIsolation(workspace, root, "local");
  await trees.createWorktree(id);
  trees.deliver(id);
  const task = registry.load(id);
  task.meta.commits.push("abc");
  registry.save(task);
  await trees.createWorktree(id);
  task.meta.status = "in_progress";
  registry.save(task);
  await runTool(workspace, "bash", { command: "true", allowNetwork: true });
  assert.deepEqual(asked, [
    ["setup", true],
    ["setup", false],
    ["command", false],
  ]);
});

test("what the setup left behind is still not the task's work after a restart", async () => {
  const { root, registry, workspace, id } = setup();
  const restarted: Workspace = { ...workspace, preexistingChanges: new Set() };
  workspace.methodology = { ...DEFAULT_METHODOLOGY, setup: "echo x > generated.txt" };
  await createIsolation(workspace, root, "local").createWorktree(id);
  const task = registry.load(id);
  task.meta.status = "in_progress";
  registry.save(task);

  const trees = createIsolation(restarted, root, "local");
  trees.switchToActiveTaskFolder();
  assert.deepEqual([...restarted.preexistingChanges], ["generated.txt"]);
  assert.match(trees.deliver(id), /Removed/);
});
