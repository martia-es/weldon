import assert from "node:assert/strict";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { move } from "../src/adapters/in/cli/ui/ink/board.ts";
import { EMPTY, edit } from "../src/adapters/in/cli/ui/ink/line.ts";
import { type Column, colorDiff } from "../src/adapters/in/cli/ui/render-views.ts";

test("the input line is edited at the cursor and recalls what was sent", () => {
  let line = edit(EMPTY, "helo", {});
  line = edit(line, "", { leftArrow: true });
  line = edit(line, "l", {});
  assert.deepEqual([line.text, line.cursor], ["hello", 4]);
  assert.equal(edit(line, "", { backspace: true }).text, "helo");
  assert.equal(edit(EMPTY, "two\nlines", {}).text, "two lines");
  const old = edit(EMPTY, "", { upArrow: true }, ["first", "second"]);
  assert.equal(old.text, "second");
  assert.equal(edit(old, "", { upArrow: true }, ["first", "second"]).text, "first");
  assert.equal(edit(old, "", { downArrow: true }, ["first", "second"]).text, "");
});

test("moving on the board skips empty columns and stays inside it", () => {
  const column = (size: number) => ({ title: "", tasks: Array(size).fill(undefined) }) as Column;
  const board = [column(3), column(0), column(1)];
  assert.deepEqual(move(board, { column: 0, row: 2 }, { rightArrow: true }), { column: 2, row: 0 });
  assert.deepEqual(move(board, { column: 2, row: 0 }, { rightArrow: true }), { column: 2, row: 0 });
  assert.deepEqual(move(board, { column: 0, row: 2 }, { downArrow: true }), { column: 0, row: 2 });
});

test("a diff keeps its text and loses control characters from the code", () => {
  const shown = colorDiff("diff --git a b\n@@ -1 +1 @@\n-old\n+new\u001b[2J");
  assert.equal(stripVTControlCharacters(shown), "diff --git a b\n@@ -1 +1 @@\n-old\n+new[2J");
});
