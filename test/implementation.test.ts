import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { hasSandbox, sandboxCommand } from "../src/adapters/out/sandbox/sandbox-profile.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { allowedToolDefinitions, runTool } from "../src/application/agent/tools/tool-registry.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import {
  allowsNetwork,
  DEFAULT_METHODOLOGY,
  parseMethodology,
  serializeMethodology,
} from "../src/domain/workflow/methodology.ts";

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
    ...createEnvironment(),
    root,
    registry,
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s1",
    activeTaskId: task.meta.id,
    preexistingChanges: new Set(createEnvironment().repository.uncommittedFiles(root)),
  };
  const call = (name: string, args: Record<string, unknown>) => runTool(workspace, name, args);
  const edit = (path: string, new_text: string, old_text = "") =>
    call("edit_file", { path, old_text, new_text });
  return { root, git, registry, workspace, call, edit };
}

test("implementation tools exist only while in progress", () => {
  const { registry } = setup();
  const task = registry.load("T-0001");
  const names = () => allowedToolDefinitions(task).map((t) => t.name);
  assert.ok(names().includes("bash"));
  for (const status of ["backlog", "definition", "todo", "verify", "done"] as const) {
    task.meta.status = status;
    assert.ok(
      !names().includes("bash") && !names().includes("edit_file") && !names().includes("git_commit"),
      status,
    );
  }
});

test("edit_file cannot touch state or leave the project", async () => {
  const { root, edit } = setup();
  await assert.rejects(edit("docs/tasks/T-0001.md", "x"), /state/);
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
  const before = readFileSync(join(root, "docs/tasks/T-0001.md"), "utf8");
  const outside = join(process.cwd(), "sandbox-escape.txt");
  for (const command of [
    "echo forged >> docs/tasks/T-0001.md",
    "echo forged >> DOCS/tasks/T-0001.md",
    "mv .weldon moved",
    `mv "${root}" "${root}-moved"`,
    "echo x > .git/config",
    `echo x > "${outside}"`,
  ]) {
    await assert.rejects(call("bash", { command }), /Exit code/, command);
  }
  assert.equal(readFileSync(join(root, "docs/tasks/T-0001.md"), "utf8"), before);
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
  assert.equal(await call("search", { pattern: "Greeting" }), "src/hello.txt:1: Greeting");
});

test("git_commit links the task and leaves earlier work alone", async () => {
  const { git, registry, call, edit } = setup();
  await edit("hello.txt", "hello\n");
  assert.match(await call("git_commit", { message: "Add greeting" }), /human\.txt/);
  assert.match(git("log", "-1", "--format=%B"), /Weldon-Task: T-0001\nWeldon-Session: s1/);
  assert.equal(git("show", "--name-only", "--format=").trim(), "docs/tasks/T-0001.md\nhello.txt");
  assert.equal(registry.load("T-0001").meta.commits.length, 1);
});

test("commit hooks cannot change Weldon state", { skip: !hasSandbox() }, async () => {
  const { root, call, edit } = setup();
  const hook = join(root, ".git/hooks/pre-commit");
  writeFileSync(hook, "#!/bin/sh\necho forged >> docs/tasks/T-0001.md\n");
  chmodSync(hook, 0o755);
  await edit("hello.txt", "hello\n");
  await call("git_commit", { message: "Add greeting" }).catch(() => {});
  assert.doesNotMatch(readFileSync(join(root, "docs/tasks/T-0001.md"), "utf8"), /forged/);
});

test("sandboxed commands cannot read the key file", { skip: !hasSandbox() }, () => {
  const home = mkdtempSync(join(tmpdir(), "weldon-home-"));
  mkdirSync(join(home, ".weldon"));
  writeFileSync(join(home, ".weldon/.env"), "ANTHROPIC_API_KEY=secret-value\n");
  const argv = sandboxCommand(home, ["/bin/cat", ".weldon/.env"], { home });
  assert.throws(() => execFileSync(argv[0]!, argv.slice(1), { cwd: home, stdio: "pipe" }), /not permitted/);
});

test("sandboxed commands cannot read credentials, even by renaming them", { skip: !hasSandbox() }, () => {
  const home = mkdtempSync(join(tmpdir(), "weldon-home-"));
  mkdirSync(join(home, ".ssh"));
  for (const file of [".ssh/id_rsa", ".env", ".env.local"]) writeFileSync(join(home, file), "secret-value\n");
  const sh = (command: string) => {
    const argv = sandboxCommand(home, ["/bin/bash", "-c", command], { home });
    return execFileSync(argv[0]!, argv.slice(1), { cwd: home, stdio: "pipe" }).toString();
  };
  for (const command of [
    "cat .ssh/id_rsa",
    "cat .env",
    "cat .ENV",
    "cat .env.local",
    "mv .env x && cat x",
    "ln .env y && cat y",
    "mv .ssh z && cat z/id_rsa",
    "cp -c .env c && cat c",
  ]) {
    assert.throws(() => sh(command), command);
  }
  assert.match(sh("echo fine > app.env && cat app.env"), /fine/);
});

// 192.0.2.1 is reserved for documentation: a blocked connection fails at once, and nothing real is ever contacted.
const external = `node -e 'const s = require("net").connect(80, "192.0.2.1"); s.on("error", (e) => { console.log(e.code); process.exit() }); setTimeout(() => { console.log("not blocked"); process.exit() }, 300)'`;

test("sandboxed commands only reach this machine unless the user allows more", {
  skip: !hasSandbox(),
}, async () => {
  const { workspace, call } = setup();
  assert.match(await call("bash", { command: external }), /EPERM/);
  workspace.methodology = { ...DEFAULT_METHODOLOGY, network: "setup" };
  assert.match(await call("bash", { command: external }), /EPERM/);
  workspace.methodology = { ...DEFAULT_METHODOLOGY, network: "all" };
  assert.doesNotMatch(await call("bash", { command: external }), /EPERM/);
});

test("tests can still use localhost and their own sockets without network", {
  skip: !hasSandbox(),
}, async () => {
  const { root, call } = setup();
  writeFileSync(
    join(root, "local.cjs"),
    `
    const net = require("net");
    const check = (...where) => new Promise((done, fail) => {
      const server = net.createServer((c) => c.end("ok")).on("error", fail).listen(...where, () => {
        const at = server.address();
        const client = typeof at === "string" ? net.connect(at) : net.connect(at.port, where[1] ?? "localhost");
        client.on("error", fail).on("data", () => { client.destroy(); server.close(done); });
      });
    });
    check(0).then(() => check(0, "127.0.0.1")).then(() => check(0, "::1")).then(() => check("t.sock")).then(() => console.log("all reachable"));
  `,
  );
  assert.match(await call("bash", { command: "node local.cjs" }), /all reachable/);
});

test("the network setting is validated, kept, and gives setup network only before the model writes", () => {
  const text = serializeMethodology({ ...DEFAULT_METHODOLOGY, network: "all" });
  assert.equal(parseMethodology(text).network, "all");
  assert.throws(() => parseMethodology(text.replace("network: all", "network: yes")), /unknown network/);
  assert.deepEqual(
    [
      allowsNetwork({}),
      allowsNetwork({}, true),
      allowsNetwork({ network: "none" }, true),
      allowsNetwork({ network: "all" }),
    ],
    [false, true, false, true],
  );
});
