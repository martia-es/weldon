import assert from "node:assert/strict";
import { test } from "node:test";
import { reply, wrap } from "../src/interfaces/cli/ui/render.ts";

test("wraps with a hanging indent", () => {
  assert.equal(wrap("- one two three four", 12), "  - one two\n    three\n    four");
});

test("only the final answer and the milestones stay on screen", () => {
  let screen = "";
  const out = { isTTY: false, write: (chunk: string) => ((screen += chunk), true) } as NodeJS.WriteStream;
  const log: string[] = [];
  const answer = reply(log, out);
  answer.text("I will read the code.");
  answer.tool("read_file", "contents", false);
  answer.tool("git_commit", "Committed abc: a.ts", false);
  answer.text("Done.");
  answer.finish();
  assert.match(screen, /Committed abc/);
  assert.match(screen, /Done\./);
  assert.doesNotMatch(screen, /I will read|contents/);
  assert.match(screen, /2 steps/);
  assert.match(log.join("\n"), /I will read[\s\S]*read_file[\s\S]*contents/);
});
