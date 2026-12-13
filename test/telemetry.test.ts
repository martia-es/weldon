import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createModels } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { createEnvironment } from "../src/adapters/out/environment.ts";
import { piProvider } from "../src/adapters/out/models/pi-ai.ts";
import { FileTaskRegistry } from "../src/adapters/out/tasks/task-files.ts";
import { memtraceSettings, memtraceTelemetry } from "../src/adapters/out/telemetry/memtrace.ts";
import { runTurn } from "../src/application/agent/agent-loop.ts";
import { Session } from "../src/application/agent/session.ts";
import { observedRegistry } from "../src/application/telemetry/observe-application.ts";
import type { Workspace } from "../src/application/workflow/workspace.ts";
import { DEFAULT_METHODOLOGY } from "../src/domain/workflow/methodology.ts";

function home(config: string): string {
  const dir = mkdtempSync(join(tmpdir(), "weldon-"));
  mkdirSync(join(dir, ".weldon"));
  writeFileSync(join(dir, ".weldon", "config.yaml"), config);
  return dir;
}

test("nothing is sent unless the configuration turns it on", () => {
  const env = { MEMTRACE_API_KEY: "k" };
  assert.equal(memtraceSettings(home("model: a/b\n"), env), undefined);
  assert.equal(memtraceSettings(home("memtrace: { enabled: false }\n"), env), undefined);
  const warnings: string[] = [];
  assert.equal(
    memtraceSettings(home("memtrace: { enabled: true }\n"), {}, (text) => warnings.push(text)),
    undefined,
  );
  assert.match(warnings[0]!, /MEMTRACE_API_KEY/);
});

/** One turn that creates a task, returning the exported spans. */
async function traced(captureContent: boolean) {
  const spans: { name: string; attributes: Record<string, unknown> }[] = [];
  const exporter = {
    export(batch: typeof spans, done: (result: { code: number }) => void) {
      spans.push(...batch);
      done({ code: 0 });
    },
    shutdown: async () => {},
  };
  const root = mkdtempSync(join(tmpdir(), "weldon-"));
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry: new FileTaskRegistry(root),
    methodology: DEFAULT_METHODOLOGY,
    sessionId: "s1",
    preexistingChanges: new Set(),
  };
  // The SDK reads this variable once, when it starts.
  const previous = process.env.MEMTRACE_CAPTURE_CONTENT;
  process.env.MEMTRACE_CAPTURE_CONTENT = String(captureContent);
  try {
    workspace.telemetry = await memtraceTelemetry(
      { endpoint: "http://localhost:1", apiKey: "k" },
      { sessionId: "s1", taskId: () => workspace.activeTaskId },
      exporter as unknown as Parameters<typeof memtraceTelemetry>[2],
    );
  } finally {
    if (previous === undefined) delete process.env.MEMTRACE_CAPTURE_CONTENT;
    else process.env.MEMTRACE_CAPTURE_CONTENT = previous;
  }
  workspace.registry = observedRegistry(workspace.registry, workspace.telemetry);
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall("create_task", { title: "Private title", type: "feature" })], {
      stopReason: "toolUse",
    }),
    fauxAssistantMessage("Private answer"),
  ]);
  await runTurn("Private request", {
    provider: piProvider(models, faux.getModel()),
    workspace,
    session: new Session(),
    signal: new AbortController().signal,
  });
  await workspace.telemetry.close();
  // With a replaced exporter, the SDK does not wait for the last span.
  await new Promise((done) => setTimeout(done, 20));
  return spans;
}

test("a turn reports its model calls, tools and task changes, without content", async () => {
  const spans = await traced(false);
  assert.deepEqual(spans.map((s) => s.name).sort(), [
    "create_task",
    "model",
    "model",
    "task created",
    "turn",
  ]);
  assert.ok(spans.every((s) => s.attributes["gen_ai.conversation.id"] === "s1"));
  assert.equal(spans.find((s) => s.name === "turn")!.attributes["weldon.task.id"], "T-0001");
  assert.doesNotMatch(JSON.stringify(spans.map((s) => s.attributes)), /Private/);
});

test("content is sent only when allowed", async () => {
  const spans = await traced(true);
  const turn = spans.find((s) => s.name === "turn")!.attributes;
  assert.match(String(turn["memtrace.input"]), /Private request/);
  assert.match(String(turn["memtrace.output"]), /Private answer/);
});
