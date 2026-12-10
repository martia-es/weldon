import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { nextStep } from "../src/adapters/in/cli/conversation-guide.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { replaceSection } from "../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

test("the next step follows the state of the task", () => {
  const task = new FileTaskRegistry(mkdtempSync(join(tmpdir(), "weldon-"))).create("Greet");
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
