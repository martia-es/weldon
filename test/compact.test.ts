import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createModels } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { piProvider } from "../src/adapters/out/models/pi-ai.ts";
import { sessionFile } from "../src/adapters/out/sessions/session-files.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { runTurn } from "../src/application/agent/agent-loop.ts";
import { Session } from "../src/application/agent/session.ts";
import { runTool } from "../src/application/agent/tools/tool-registry.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function workspaceAt(root: string): Workspace {
  return {
    ...createEnvironment(),
    root,
    registry: new FileTaskRegistry(root),
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s1",
    preexistingChanges: new Set(),
  };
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
  session.addMessage({ role: "user", content: `old request ${"y".repeat(8_000)}`, timestamp: 1 });
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall("read_file", { path: "big.txt" })], { stopReason: "toolUse" }),
    fauxAssistantMessage("THE SUMMARY"),
    fauxAssistantMessage("done"),
  ]);
  await runTurn("read it", {
    provider,
    workspace: workspaceAt(root),
    session,
    signal: new AbortController().signal,
  });

  const sent = session.messagesForModel();
  assert.match(String(sent[0]!.content), /THE SUMMARY/);
  assert.doesNotMatch(JSON.stringify(sent), /old request/);
  // The call stays with its result.
  assert.deepEqual(
    sent.map((m) => m.role),
    ["user", "assistant", "toolResult", "assistant"],
  );

  const resumed = new Session(sessionFile(path));
  assert.deepEqual(
    resumed.messagesForModel().map((m) => m.role),
    sent.map((m) => m.role),
  );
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

test("search takes patterns and skips ignored and secret files", async () => {
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  writeFileSync(join(root, ".gitignore"), "dist.js\n");
  writeFileSync(join(root, "a.js"), "const one = 1;\nlet two = 2;\n");
  writeFileSync(join(root, "dist.js"), "const built = 1;\n");
  writeFileSync(join(root, ".env"), "const SECRET=1\n");
  const workspace = workspaceAt(root);
  assert.equal(
    await runTool(workspace, "search", { pattern: "^(const|let) " }),
    "a.js:1: const one = 1;\na.js:2: let two = 2;",
  );
  assert.equal(await runTool(workspace, "search", { pattern: "absent" }), "No matches");
  await assert.rejects(runTool(workspace, "search", { pattern: "(" }), /Search failed/);
  assert.equal(await runTool(workspace, "read_file", { path: "a.js", offset: 2, limit: 1 }), "let two = 2;");
});
