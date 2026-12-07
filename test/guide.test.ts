import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { nextStep } from "../src/guide.ts";
import { DEFAULT_METHODOLOGY } from "../src/methodology.ts";
import { TaskRegistry } from "../src/registry.ts";
import { replaceSection } from "../src/task.ts";

test("the next step follows the state of the task", () => {
  const task = new TaskRegistry(mkdtempSync(join(tmpdir(), "weldon-"))).create("Greet");
  const step = () => nextStep(task, DEFAULT_METHODOLOGY);
  assert.match(nextStep(undefined, DEFAULT_METHODOLOGY, 2), /Describe.*2 open tasks/);
  assert.match(step(), /define it/);
  task.meta.status = "definition";
  assert.match(step(), /incomplete/);
  task.body = replaceSection(task.body, "Open questions", "- [ ] Which language?");
  assert.match(step(), /1 open question\./);
  task.meta.status = "verify";
  assert.match(step(), /review.*\/approve/);
});
