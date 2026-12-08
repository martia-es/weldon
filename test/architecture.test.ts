// The rules of ports and adapters: the inside never reaches for the outside.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const OUTSIDE = /from "(node:(fs|os|child_process|readline)|@clack\/|[./]*\/(adapters|interfaces)\/)/;

test("the core, the use cases and the conversation do not depend on adapters", () => {
  const folder = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts")).map((file) => `${dir}/${file}`);
  const inside = [...folder("src/core"), ...folder("src/application"), ...folder("src/agent")];
  assert.deepEqual(inside.filter((file) => OUTSIDE.test(readFileSync(file, "utf8"))), []);
  // Libraries behind an adapter may lend their types, nothing else.
  assert.deepEqual(inside.filter((file) => /^import (?!type ).*@earendil-works/m.test(readFileSync(file, "utf8"))), []);
});
