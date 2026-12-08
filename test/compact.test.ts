import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createModels } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { runTurn } from "../src/agent/loop.ts";
import { sessionFile } from "../src/adapters/storage/session-files.ts";
import { Session } from "../src/agent/session.ts";
import { DEFAULT_METHODOLOGY } from "../src/core/workflow/methodology.ts";
import { piProvider } from "../src/adapters/model/pi-ai.ts";
import { FileTaskRegistry } from "../src/adapters/storage/task-files.ts";
import { localMachine } from "../src/adapters/local.ts";
import { runTool } from "../src/agent/tools/index.ts";
import type { Workspace } from "../src/core/workspace.ts";

function workspaceAt(root: string): Workspace {
  return { ...localMachine(), root, registry: new FileTaskRegistry(root), methodology: DEFAULT_METHODOLOGY, sessionId: "s1", revision: () => undefined, baseline: new Set() };
}

test("a long conversation is summarized for the model and kept whole on disk", async () => {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  writeFileSync(join(root, "big.txt"), "x".repeat(20_000));
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const provider = { ...piProvider(models, faux.getModel()), contextWindow: 8_000 };
  const path = join(root, "session.jsonl");
  const session = new Session(sessionFile(path));
  session.add({ role: "user", content: `old request ${"y".repeat(8_000)}`, timestamp: 1 });
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall("read_file", { path: "big.txt" })], { stopReason: "toolUse" }),
    fauxAssistantMessage("THE SUMMARY"),
    fauxAssistantMessage("done"),
  ]);
  await runTurn("read it", { provider, workspace: workspaceAt(root), session, signal: new AbortController().signal });

  const sent = session.context();
  assert.match(String(sent[0]!.content), /THE SUMMARY/);
  assert.doesNotMatch(JSON.stringify(sent), /old request/);
  // The call stays with its result.
  assert.deepEqual(sent.map((m) => m.role), ["user", "assistant", "toolResult", "assistant"]);

  const resumed = new Session(sessionFile(path));
  assert.deepEqual(resumed.context().map((m) => m.role), sent.map((m) => m.role));
  assert.match(JSON.stringify(resumed.messages), /old request/);
});

test("long files are read in parts, saying so", async () => {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  writeFileSync(join(root, "long.txt"), Array.from({ length: 10_000 }, (_, i) => `line ${i + 1}`).join("\n"));
  const first = await runTool(workspaceAt(root), "read_file", { path: "long.txt" });
  const next = Number(/offset (\d+) to continue/.exec(first)?.[1]);
  assert.ok(next > 1);
  const second = await runTool(workspaceAt(root), "read_file", { path: "long.txt", offset: next });
  assert.ok(second.startsWith(`line ${next}\n`));
});
