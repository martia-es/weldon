// The rules of ports and adapters: dependencies only point inwards.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const folder = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => `${dir}/${file}`);
const matching = (dirs: string[], pattern: RegExp) =>
  dirs.flatMap(folder).filter((file) => pattern.test(readFileSync(file, "utf8")));

test("the domain, the ports and the application do not depend on adapters", () => {
  const inside = ["src/domain", "src/ports", "src/application"];
  assert.deepEqual(
    matching(inside, /from "(node:(fs|os|child_process|readline)|@clack\/|[./]*\/adapters\/)/),
    [],
  );
  // Libraries behind an adapter may lend their types, nothing else.
  assert.deepEqual(matching(inside, /^import (?!type ).*@earendil-works/m), []);
});

test("the domain and the ports do not depend on the application", () => {
  assert.deepEqual(matching(["src/domain"], /from "[./]*\/(ports|application)\//), []);
  assert.deepEqual(matching(["src/ports"], /from "[./]*\/application\//), []);
});
