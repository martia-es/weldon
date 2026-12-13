import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { history } from "../src/adapters/in/cli/ui/render-conversation.ts";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { listSessions, sessionFile } from "../src/adapters/out/sessions/session-files.ts";
import { Session } from "../src/application/agent/session.ts";
import {
  preexistingChangesOnResume,
  uncommittedSessionFiles,
} from "../src/application/git/preexisting-changes.ts";

test("lists past sessions, most recent first, and replays their messages", () => {
  const dir = mkdtempSync(join(tmpdir(), "weldon-"));
  assert.deepEqual(listSessions(dir), []);
  const old = new Session(sessionFile(join(dir, "old.jsonl")));
  old.addMessage({ role: "user", content: "add login", timestamp: 1 });
  old.addMessage({ role: "user", content: "[Weldon] approved", timestamp: 2 });
  old.addMessage({ role: "user", content: "use email", timestamp: 3 });
  utimesSync(join(dir, "old.jsonl"), 1, 1);
  new Session(sessionFile(join(dir, "new.jsonl"))).addMessage({ role: "user", content: "b", timestamp: 4 });

  const [first, second] = listSessions(dir);
  assert.equal(first?.id, "new");
  assert.deepEqual([second?.title, second?.last], ["add login", "use email"]);
  const shown = history(new Session(sessionFile(join(dir, "old.jsonl"))).messages);
  assert.match(shown, /add login[\s\S]*use email/);
  assert.doesNotMatch(shown, /Weldon/);
});

test("a resumed session still owns the changes it left, unless someone touched them", () => {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const { repository } = createEnvironment();
  const write = (name: string, text: string) => writeFileSync(join(root, name), text);
  write("human.txt", "mine");
  const preexistingChanges = new Set(repository.uncommittedFiles(root));
  write("agent.txt", "done by the agent");
  write("edited.txt", "done by the agent");

  const path = join(mkdtempSync(join(tmpdir(), "weldon-")), "s.jsonl");
  new Session(sessionFile(path)).saveUncommittedFiles(
    uncommittedSessionFiles({ repository, root, preexistingChanges }),
  );
  write("edited.txt", "changed by the human afterwards");
  write("later.txt", "mine");

  const { uncommittedFiles } = new Session(sessionFile(path));
  assert.deepEqual([...preexistingChangesOnResume({ repository, root }, uncommittedFiles)].sort(), [
    "edited.txt",
    "human.txt",
    "later.txt",
  ]);
});
