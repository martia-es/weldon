import assert from "node:assert/strict";
import { mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findSession, Session } from "../src/agent.ts";

test("resumes the most recent session with its messages", () => {
  const dir = mkdtempSync(join(tmpdir(), "weldon-"));
  assert.throws(() => findSession(dir), /no sessions/);
  new Session(join(dir, "old.jsonl")).add({ role: "user", content: "a", timestamp: 1 });
  utimesSync(join(dir, "old.jsonl"), 1, 1);
  new Session(join(dir, "new.jsonl")).add({ role: "user", content: "b", timestamp: 2 });

  assert.equal(findSession(dir), "new");
  assert.equal(findSession(dir, "old"), "old");
  assert.throws(() => findSession(dir, "nope"), /not found/);
  assert.equal(new Session(join(dir, "old.jsonl")).messages[0]?.content, "a");
});
