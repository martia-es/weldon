import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_METHODOLOGY } from "../src/core/workflow/methodology.ts";
import { FileTaskRegistry } from "../src/adapters/storage/task-files.ts";
import { localMachine } from "../src/adapters/local.ts";
import { hasSandbox, sandboxCommand } from "../src/adapters/sandbox/sandbox.ts";
import { allowedTools, runTool } from "../src/agent/tools/index.ts";
import type { Workspace } from "../src/core/workspace.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root }).toString();
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(root, "human.txt"), "uncommitted work\n");
  const registry = new FileTaskRegistry(root);
  const task = registry.create("Greeting");
  task.meta.status = "in_progress";
  registry.save(task);
  const workspace: Workspace = {
    ...localMachine(),
    root, registry, methodology: DEFAULT_METHODOLOGY, sessionId: "s1", activeTaskId: task.meta.id,
    revision: () => undefined, baseline: new Set(localMachine().repository.dirtyFiles(root)),
  };
  const call = (name: string, args: Record<string, unknown>) => runTool(workspace, name, args);
  const edit = (path: string, new_text: string, old_text = "") => call("edit_file", { path, old_text, new_text });
  return { root, git, registry, workspace, call, edit };
}

test("implementation tools exist only while in progress", () => {
  const { registry } = setup();
  const task = registry.load("T-0001");
  const names = () => allowedTools(task).map((t) => t.name);
  assert.ok(names().includes("bash"));
  for (const status of ["backlog", "definition", "todo", "verify", "done"] as const) {
    task.meta.status = status;
    assert.ok(!names().includes("bash") && !names().includes("edit_file") && !names().includes("git_commit"), status);
  }
});

test("edit_file cannot touch state or leave the project", async () => {
  const { root, edit } = setup();
  await assert.rejects(edit(".weldon/tasks/T-0001.md", "x"), /state/);
  await assert.rejects(edit(".GIT/hooks/pre-commit", "x"), /state/);
  await assert.rejects(edit("../outside.txt", "x"), /outside/);
  symlinkSync(join(root, "..", "weldon-dangling"), join(root, "link"));
  await assert.rejects(edit("link", "x"));
  await edit("src/hello.txt", "hello\n");
  await edit("src/hello.txt", "bye", "hello");
  assert.equal(readFileSync(join(root, "src/hello.txt"), "utf8"), "bye\n");
});

test("the sandbox protects state and files outside the project", { skip: !hasSandbox() }, async () => {
  const { root, call } = setup();
  const before = readFileSync(join(root, ".weldon/tasks/T-0001.md"), "utf8");
  const outside = join(process.cwd(), "sandbox-escape.txt");
  for (const command of [
    "echo forged >> .weldon/tasks/T-0001.md",
    "echo forged >> .WELDON/tasks/T-0001.md",
    "mv .weldon moved",
    `mv "${root}" "${root}-moved"`,
    "echo x > .git/config",
    `echo x > "${outside}"`,
  ]) {
    await assert.rejects(call("bash", { command }), /Exit code/, command);
  }
  assert.equal(readFileSync(join(root, ".weldon/tasks/T-0001.md"), "utf8"), before);
  assert.ok(!existsSync(outside));
  assert.match(await call("bash", { command: "echo ok > made.txt && cat made.txt" }), /ok/);
});

test("commands do not receive credentials", { skip: !hasSandbox() }, async () => {
  const { call } = setup();
  process.env.FAKE_API_KEY = "secret-value";
  assert.doesNotMatch(await call("bash", { command: "env" }), /secret-value/);
  delete process.env.FAKE_API_KEY;
});

test("listing and searching skip Weldon state", async () => {
  const { call, edit } = setup();
  await edit("src/hello.txt", "Greeting\n");
  assert.equal(await call("list_files", {}), "human.txt\nsrc/hello.txt");
  assert.equal(await call("search", { text: "Greeting" }), "src/hello.txt:1: Greeting");
});

test("git_commit links the task and leaves earlier work alone", async () => {
  const { git, registry, call, edit } = setup();
  await edit("hello.txt", "hello\n");
  assert.match(await call("git_commit", { message: "Add greeting" }), /human\.txt/);
  assert.match(git("log", "-1", "--format=%B"), /Weldon-Task: T-0001\nWeldon-Session: s1/);
  assert.equal(git("show", "--name-only", "--format=").trim(), "hello.txt");
  assert.equal(registry.load("T-0001").meta.commits.length, 1);
});

test("commit hooks cannot change Weldon state", { skip: !hasSandbox() }, async () => {
  const { root, call, edit } = setup();
  const hook = join(root, ".git/hooks/pre-commit");
  writeFileSync(hook, "#!/bin/sh\necho forged >> .weldon/tasks/T-0001.md\n");
  chmodSync(hook, 0o755);
  await edit("hello.txt", "hello\n");
  await call("git_commit", { message: "Add greeting" }).catch(() => {});
  assert.doesNotMatch(readFileSync(join(root, ".weldon/tasks/T-0001.md"), "utf8"), /forged/);
});

test("sandboxed commands cannot read the key file", { skip: !hasSandbox() }, () => {
  const home = mkdtempSync(join(tmpdir(), "weldon-home-"));
  mkdirSync(join(home, ".weldon"));
  writeFileSync(join(home, ".weldon/.env"), "ANTHROPIC_API_KEY=secret-value\n");
  const argv = sandboxCommand(home, ["/bin/cat", ".weldon/.env"], { home });
  assert.throws(() => execFileSync(argv[0]!, argv.slice(1), { cwd: home, stdio: "pipe" }), /not permitted/);
});
