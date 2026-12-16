import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runSandboxCommand } from "../src/adapters/in/cli/sandbox-command.ts";
import { containerName, containerState } from "../src/adapters/out/container/container.ts";
import { createContainerIsolation } from "../src/adapters/out/container/container-isolation.ts";
import { findEngine } from "../src/adapters/out/container/engine.ts";
import { listCaches, removeImage } from "../src/adapters/out/container/sandboxes.ts";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { runTool } from "../src/application/agent/tools/tool-registry.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { DEFAULT_METHODOLOGY, parseMethodology } from "../src/domain/workflow/methodology.ts";

const engine = findEngine();
const skip = engine ? false : "no Docker or Podman running";
const names: string[] = [];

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
  const audit = join(root, "..", "audit");
  const trees = createContainerIsolation(workspace, root, "local", { engine, audit });
  names.push(containerName(root, task.meta.id));
  const inProgress = () => {
    const current = registry.load(task.meta.id);
    current.meta.status = "in_progress";
    registry.save(current);
  };
  return { root, git, registry, workspace, trees, id: task.meta.id, audit, inProgress };
}

after(() => {
  for (const name of names) engine?.call(["rm", "-f", name]);
});

test("the task works on its own copy, in a container", { skip }, async () => {
  const { root, workspace, trees, id, inProgress } = setup();
  await trees.createWorktree(id);
  inProgress();
  assert.equal(workspace.root, "/work");
  await runTool(workspace, "bash", { command: "echo hi > app.txt" });
  assert.ok(!existsSync(join(root, "app.txt")), "the project on this machine is untouched");
  assert.match(await runTool(workspace, "list_files", {}), /app\.txt/);
  assert.doesNotMatch(await runTool(workspace, "list_files", {}), /wip\.txt/);
  assert.equal(await runTool(workspace, "read_file", { path: "app.txt" }), "hi\n");
  await assert.rejects(runTool(workspace, "read_file", { path: "../etc/passwd" }), /outside the project/);
  await assert.rejects(runTool(workspace, "read_file", { path: "/etc/passwd" }), /outside the project/);
});

test("the container reports its creation and its commands carry its name", { skip }, async () => {
  const { workspace, trees, id, inProgress } = setup();
  const steps: { kind: string; name: string; attributes?: Record<string, unknown> }[] = [];
  workspace.telemetry = {
    start: (kind, name) => (result) => void steps.push({ kind, name, attributes: result?.attributes }),
    close: async () => {},
  };
  await trees.createWorktree(id);
  inProgress();
  const created = steps.find((step) => step.name === "sandbox created");
  assert.ok(created, "creating the container is reported");
  assert.equal(created.attributes?.["weldon.sandbox.event"], "created");
  assert.equal(created.attributes?.["container.name"], names.at(-1));
  assert.match(String(created.attributes?.["container.id"]), /^[0-9a-f]{12,}$/);
  assert.equal(workspace.sandboxName, names.at(-1), "the commands know which container they run in");
});

test("the container cannot see this machine or reach the network", { skip }, async () => {
  const { workspace, trees, id, inProgress } = setup();
  await trees.createWorktree(id);
  inProgress();
  assert.equal(
    (await runTool(workspace, "bash", { command: "ls /Users 2>&1 || echo none" })).trim(),
    "ls: /Users: No such file or directory\nnone",
  );
  assert.equal((await runTool(workspace, "bash", { command: "ls /sys/class/net" })).trim(), "lo");
  assert.equal(
    (await runTool(workspace, "bash", { command: "env | grep -ci 'key\\|token' || true" })).trim(),
    "0",
  );
});

test("commits come out only if they stay inside the task", { skip }, async () => {
  const { root, git, registry, workspace, trees, id, inProgress, audit } = setup();
  await trees.createWorktree(id);
  inProgress();
  const task = registry.load(id);
  task.body = task.body.replace("## Files\n", "## Files\n- app.txt\n");
  registry.save(task);
  await runTool(workspace, "bash", { command: "echo hi > app.txt" });
  assert.match(await runTool(workspace, "git_commit", { message: "work" }), /Committed/);
  assert.equal(git(root, "log", "-1", "--format=%s"), "start");

  assert.match(trees.deliver(id), /git merge weldon\/T-0001/);
  assert.equal(git(root, "show", "weldon/T-0001-anadir-version:app.txt"), "hi");
  assert.equal(workspace.root, root);
  assert.equal(containerState(engine!, containerName(root, id)), "stopped");
  const log = readFileSync(join(audit, id, "commands.jsonl"), "utf8");
  assert.match(log, /echo hi > app\.txt/);
  assert.ok(existsSync(join(audit, id, "changes.bundle")));
  assert.match(readFileSync(join(audit, id, "files.txt"), "utf8"), /app\.txt/);
});

test("commits that touch files outside the task are not taken out", { skip }, async () => {
  const { root, git, registry, workspace, trees, id, inProgress, audit } = setup();
  await trees.createWorktree(id);
  inProgress();
  const task = registry.load(id);
  task.body = task.body.replace("## Files\n", "## Files\n- app.txt\n");
  registry.save(task);
  // The agent's own checks are bypassed by committing with Git directly.
  await runTool(workspace, "bash", { command: "echo x > other.txt && git add -A && git commit -qm sneaky" });
  assert.match(trees.deliver(id), /outside the task \(other\.txt\)/);
  assert.equal(git(root, "branch", "--list", "weldon/*"), "");
  assert.ok(existsSync(join(audit, id, "changes.bundle")));
});

test("the container is cut off from the network unless the setup needs it", { skip }, async () => {
  const { workspace, trees, id, inProgress } = setup();
  workspace.methodology = { ...DEFAULT_METHODOLOGY, setup: "ls /sys/class/net > nets.txt" };
  await trees.createWorktree(id);
  inProgress();
  assert.match(await runTool(workspace, "bash", { command: "cat nets.txt" }), /eth0/);
  assert.equal((await runTool(workspace, "bash", { command: "ls /sys/class/net" })).trim(), "lo");
});

test("sandbox: container needs a branch to bring the work out", () => {
  const text = (extra: string) => `---\ndelivery: none\n${extra}gates: {}\n---\n`;
  assert.throws(() => parseMethodology(text("sandbox: container\n")), /needs a branch/);
  assert.throws(() => parseMethodology(text("sandbox: vm\n")), /unknown sandbox/);
  assert.equal(parseMethodology(text("sandbox: local\n")).sandbox, "local");
});

/** What a command prints, and its exit code. */
function capture(run: () => number): { code: number; out: string } {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...args) => void lines.push(args.join(" "));
  try {
    return { code: run(), out: lines.join("\n") };
  } finally {
    console.log = log;
  }
}

test("a second task with the same dependencies skips the setup", { skip }, async () => {
  const { root, git, registry, workspace, trees, id } = setup();
  writeFileSync(join(root, ".gitignore"), ".weldon/\nnode_modules/\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "ignore deps");
  const setupCommand = "mkdir -p node_modules && date +%s%N > node_modules/stamp";
  workspace.methodology = { ...DEFAULT_METHODOLOGY, setup: setupCommand };
  try {
    await trees.createWorktree(id);
    const first = (await runTool(workspace, "read_file", { path: "node_modules/stamp" })).trim();
    assert.match(first, /^\d+$/);
    assert.equal(listCaches(engine!, root).length, 1);

    const other = registry.create("Otra tarea");
    workspace.activeTaskId = other.meta.id;
    names.push(containerName(root, other.meta.id));
    await trees.createWorktree(other.meta.id);
    const inProgress = registry.load(other.meta.id);
    inProgress.meta.status = "in_progress";
    registry.save(inProgress);
    assert.equal((await runTool(workspace, "read_file", { path: "node_modules/stamp" })).trim(), first);
    assert.match(
      await runTool(workspace, "bash", { command: "git branch --show-current" }),
      /weldon\/T-0002/,
    );
    assert.equal(
      (await runTool(workspace, "bash", { command: "git branch" })).split("\n").filter(Boolean).length,
      1,
    );
  } finally {
    for (const name of names) engine!.call(["rm", "-f", name]);
    for (const tag of listCaches(engine!, root)) removeImage(engine!, tag);
  }
});

test("weldon sandbox lists, shows the log, exports and removes", { skip }, async () => {
  const { root, workspace, trees, id, inProgress, audit } = setup();
  await trees.createWorktree(id);
  inProgress();
  await runTool(workspace, "bash", { command: "echo hi > app.txt" });
  const listed = capture(() => runSandboxCommand(["list"], root, audit));
  assert.match(listed.out, /T-0001\s+running/);
  assert.match(capture(() => runSandboxCommand(["prune"], root, audit)).out, /Nothing to remove/);
  assert.match(capture(() => runSandboxCommand(["log", id], root, audit)).out, /0 .*echo hi > app\.txt/);
  const tar = join(audit, "container.tar");
  assert.equal(capture(() => runSandboxCommand(["export", id, tar], root, audit)).code, 0);
  assert.ok(existsSync(tar));
  assert.equal(capture(() => runSandboxCommand(["rm", id], root, audit)).code, 0);
  assert.equal(containerState(engine!, containerName(root, id)), "missing");
  assert.ok(existsSync(join(audit, id, "commands.jsonl")));
});
