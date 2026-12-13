import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { piProvider } from "../src/adapters/out/models/pi-ai.ts";
import { run } from "../src/adapters/out/sandbox/sandboxed-runner.ts";
import { sessionFile } from "../src/adapters/out/sessions/session-files.ts";
import { Session } from "../src/application/agent/session.ts";

test("asks the provider to retry passing failures", async () => {
  let retries: number | undefined;
  const models = {
    async *streamSimple(_model: unknown, _context: unknown, options: { maxRetries?: number }) {
      retries = options.maxRetries;
    },
  };
  const provider = piProvider(models as never, {} as never);
  for await (const _ of provider.stream({
    system: "",
    messages: [],
    tools: [],
    signal: new AbortController().signal,
  }));
  assert.equal(retries, 3);
});

test("a line cut halfway does not lose the session, nor what is written after it", () => {
  const path = join(mkdtempSync(join(tmpdir(), "weldon-")), "s.jsonl");
  new Session(sessionFile(path)).addMessage({ role: "user", content: "first", timestamp: 1 });
  appendFileSync(path, '{"type":"mess');
  new Session(sessionFile(path)).addMessage({ role: "user", content: "second", timestamp: 2 });
  assert.deepEqual(
    new Session(sessionFile(path)).messages.map((m) => m.content),
    ["first", "second"],
  );
});

test("says when the output of a command was truncated", async () => {
  const long = await run([process.execPath, "-e", "process.stdout.write('a'.repeat(40000))"], tmpdir());
  assert.match(long.output, /^\[Truncated: only the last 30000 characters/);
  const short = await run([process.execPath, "-e", "process.stdout.write('ok')"], tmpdir());
  assert.equal(short.output, "ok");
});
