// The rules of ports and adapters: the inside never reaches for the outside.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const OUTSIDE = /from "(node:(fs|os|child_process|readline)|@clack\/|[./]*\/(adapters|execution|interfaces)\/)/;

test("the core and the conversation do not depend on adapters", () => {
  const core = readdirSync("src/core", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  const inside = [...core.map((file) => `src/core/${file}`), "src/agent/loop.ts", "src/agent/session.ts", "src/agent/compact.ts"];
  assert.deepEqual(inside.filter((file) => OUTSIDE.test(readFileSync(file, "utf8"))), []);
});
