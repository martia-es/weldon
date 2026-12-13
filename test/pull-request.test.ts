import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { createIsolation } from "../src/adapters/out/git/worktree.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { describePullRequest } from "../src/application/git/describe-pull-request.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { replaceSection, type Task } from "../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

const nothing = { folders: [], secrets: [] };

function task(parseSections: Record<string, string>, meta: Partial<Task["meta"]> = {}): Task {
  const body = Object.entries(parseSections).reduce(
    (text, [name, content]) => replaceSection(text, name, content),
    "",
  );
  return {
    meta: {
      id: "T-0001",
      title: "Add version",
      type: "feature",
      status: "done",
      blocked: null,
      requirements: [],
      sessions: [],
      commits: [],
      verifications: [],
      approvals: [],
      created: "2026-01-01",
      ...meta,
    },
    body,
  };
}

const verification = (check: string, exit_code: number, revision: string) => ({
  check,
  command: "secret-command --flag",
  exit_code,
  revision,
  at: "",
});

test("describes what was asked, decided, accepted and checked", () => {
  const { title, body } = describePullRequest(
    task(
      {
        Problem: "Nobody knows which version runs.",
        "Open questions": "- [x] Which format? → semver",
        Decisions: "- Assumed: keep the current output\n- internal note",
        "Acceptance criteria": "- [x] --version prints it",
        History: "- 2026-01-01 result rejected: private reason",
      },
      {
        approvals: [{ kind: "result", by: "someone", at: "", revision: "abcdef1234567" }],
        verifications: [
          verification("old", 0, "1111111"),
          verification("test", 1, "abcdef1234567"),
          verification("test", 0, "abcdef1234567"),
        ],
      },
    ),
    nothing,
  );
  assert.equal(title, "Add version");
  assert.equal(
    body,
    `## What was asked

**Problem**

Nobody knows which version runs.

## What was decided

**Answered questions**

- Which format? → semver

**Assumed without asking**

- keep the current output

## Acceptance criteria

- [x] --version prints it

## Checks

- test: passed

Result accepted at commit abcdef1.

---
Weldon task T-0001 (feature).`,
  );
});

test("keeps secrets, local paths and pasted output out", () => {
  const { title, body } = describePullRequest(
    task(
      {
        Problem: [
          "Fails in /Users/ana/My App/src/a.ts and /home/ana/notes.txt, see ~/.weldon/.env",
          "API_KEY=abc123456 with Authorization: Bearer abcdefgh12345 and custom-value-9",
          "Clone https://ana:hunter2@example.com/repo and use ghp_abcdefghijklmnopqrstuvwx",
          "```",
          "TRACE full command output",
          "```",
          "Ask @ana. The route /api/users and https://example.com/home/page stay.",
        ].join("\n"),
        "Acceptance criteria": "- [x] reads C:\\Users\\ana\\file.txt",
      },
      { title: `Fix sk-${"a1".repeat(12)}` },
    ),
    { folders: ["/Users/ana/My App"], secrets: ["custom-value-9"] },
  );
  const published = `${title}\n${body}`;
  for (const leak of [
    "ana/",
    "My App",
    "abc123456",
    "abcdefgh12345",
    "custom-value-9",
    "hunter2",
    "ghp_",
    "a1a1",
    "TRACE",
    ".weldon/",
    "C:\\",
  ]) {
    assert.ok(!published.includes(leak), leak);
  }
  assert.match(body, /Fails in src\/a\.ts and \[local path\]/);
  assert.match(body, /code block omitted/);
  assert.match(body, /`@ana`/);
  assert.match(body, /\/api\/users and https:\/\/example\.com\/home\/page stay/);
});

test("skips empty parts, says when no checks ran and shortens long text", () => {
  const { body } = describePullRequest(task({ Problem: "line\n".repeat(100) }), nothing);
  assert.ok(!body.includes("What was decided") && !body.includes("Acceptance criteria"));
  assert.match(body, /No automated checks were recorded/);
  assert.match(body, /…/);
  assert.ok(body.length < 400);
});

test("delivery opens the pull request with that description", async () => {
  const base = mkdtempSync(join(tmpdir(), "weldon-pr-"));
  const [root, remote, bin] = ["app", "remote", "bin"].map((name) => join(base, name)) as [
    string,
    string,
    string,
  ];
  for (const dir of [root, remote, bin]) mkdirSync(dir);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
  git(remote, "init", "-q", "--bare");
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@t");
  writeFileSync(join(root, ".gitignore"), ".weldon/\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  git(root, "remote", "add", "origin", remote);
  // A fake `gh`, so no real pull request can be opened.
  const sent = join(base, "args");
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh\nprintf '%s\\n' "$@" > '${sent}'\necho https://example.com/pr/1\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);

  const registry = new FileTaskRegistry(root);
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry,
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s",
    preexistingChanges: new Set(),
  };
  const created = registry.create("Add version");
  const trees = createIsolation(workspace, root, "pr");
  await trees.createWorktree(created.meta.id);
  const saved = registry.load(created.meta.id);
  registry.save({ ...saved, body: replaceSection(saved.body, "Problem", `Broken in ${root}/a.ts`) });

  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  try {
    assert.match(trees.deliver(created.meta.id), /Pull request: https:\/\/example\.com\/pr\/1/);
  } finally {
    process.env.PATH = path;
  }
  const args = readFileSync(sent, "utf8");
  assert.match(
    args,
    /--title\nAdd version\n--body\n## What was asked[\s\S]*Broken in a\.ts[\s\S]*Weldon task T-0001/,
  );
});
