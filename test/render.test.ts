import assert from "node:assert/strict";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { replyRenderer, wrap } from "../src/adapters/in/cli/ui/render-conversation.ts";

test("wraps with a hanging indent", () => {
  assert.equal(wrap("- one two three four", 12), "  - one two\n    three\n    four");
});

test("text appears as it arrives, and steps stay collapsed", () => {
  let screen = "";
  const out = { isTTY: false, write: (chunk: string) => ((screen += chunk), true) } as NodeJS.WriteStream;
  const log: string[] = [];
  const answer = replyRenderer(log, out);
  answer.text("I will re");
  assert.match(screen, /I will$/);
  answer.text("ad the **code**.");
  answer.tool("read_file", "contents", false);
  answer.tool("git_commit", "Committed abc: a.ts", false);
  answer.text("Done.");
  answer.finish();
  assert.match(
    stripVTControlCharacters(screen),
    /I will read the code\.\n[\s\S]*Committed abc[\s\S]*Done\.\n/,
  );
  assert.doesNotMatch(screen, /contents|\*\*/);
  assert.match(screen, /2 steps/);
  assert.match(log.join("\n"), /read_file[\s\S]*contents/);
});

test("while a tool runs, the screen says which one", () => {
  let screen = "";
  const out = { isTTY: true, write: (chunk: string) => ((screen += chunk), true) } as NodeJS.WriteStream;
  const answer = replyRenderer([], out);
  answer.toolStart("bash", { command: "npm test" });
  assert.match(stripVTControlCharacters(screen), /Running: npm test · 0s · Esc to stop/);
  answer.finish();
});
