import assert from "node:assert/strict";
import { mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listSessions, sessionFile } from "../src/adapters/out/storage/session-files.ts";
import { Session } from "../src/application/agent/session.ts";
import { history } from "../src/adapters/in/cli/ui/render.ts";

test("lists past sessions, most recent first, and replays their messages", () => {
  const dir = mkdtempSync(join(tmpdir(), "weldon-"));
  assert.deepEqual(listSessions(dir), []);
  const old = new Session(sessionFile(join(dir, "old.jsonl")));
  old.add({ role: "user", content: "add login", timestamp: 1 });
  old.add({ role: "user", content: "[Weldon] approved", timestamp: 2 });
  old.add({ role: "user", content: "use email", timestamp: 3 });
  utimesSync(join(dir, "old.jsonl"), 1, 1);
  new Session(sessionFile(join(dir, "new.jsonl"))).add({ role: "user", content: "b", timestamp: 4 });

  const [first, second] = listSessions(dir);
  assert.equal(first?.id, "new");
  assert.deepEqual([second?.title, second?.last], ["add login", "use email"]);
  const shown = history(new Session(sessionFile(join(dir, "old.jsonl"))).messages);
  assert.match(shown, /add login[\s\S]*use email/);
  assert.doesNotMatch(shown, /Weldon/);
});
