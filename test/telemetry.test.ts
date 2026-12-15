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
import { otlpTelemetry, telemetrySettings } from "../src/adapters/out/telemetry/otlp.ts";
import { redact } from "../src/adapters/out/telemetry/redaction.ts";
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
  const env = { BACKEND_KEY: "k" };
  assert.equal(telemetrySettings(home("model: a/b\n"), env), undefined);
  assert.equal(telemetrySettings(home("telemetry: { enabled: false }\n"), env), undefined);
  const warnings: string[] = [];
  const withKey = home("telemetry: { enabled: true, api_key_env: BACKEND_KEY }\n");
  assert.equal(
    telemetrySettings(withKey, {}, (text) => warnings.push(text)),
    undefined,
  );
  assert.match(warnings[0]!, /BACKEND_KEY/);
  assert.equal(telemetrySettings(withKey, env)?.apiKey, "k");
  // MemTrace is the default and needs the key of its experiment.
  assert.equal(
    telemetrySettings(home("telemetry: { enabled: true }\n"), {}, () => {}),
    undefined,
  );
  assert.equal(
    telemetrySettings(home("telemetry: { enabled: true }\n"), { MEMTRACE_API_KEY: "m" })?.captureContent,
    false,
  );
  // A generic collector without authentication needs no key.
  const collector = home("telemetry: { enabled: true, backend: otlp }\n");
  assert.equal(telemetrySettings(collector, {})?.captureContent, false);
  const allowed = home("telemetry: { enabled: true, backend: otlp, capture_content: true }\n");
  assert.equal(telemetrySettings(allowed, {})?.captureContent, true);
});

test("the backend is chosen in the configuration", () => {
  const env = { MEMTRACE_API_KEY: "m" };
  assert.equal(telemetrySettings(home("telemetry: { enabled: true }\n"), env)?.backend, "memtrace");
  assert.equal(telemetrySettings(home("telemetry: { enabled: true, backend: otlp }\n"), {})?.backend, "otlp");
  assert.match(
    telemetrySettings(home("telemetry: { enabled: true }\n"), env)!.endpoint,
    /8080\/api\/v1\/ingest/,
  );
  const warnings: string[] = [];
  assert.equal(
    telemetrySettings(home("telemetry: { enabled: true, backend: nope }\n"), {}, (text) =>
      warnings.push(text),
    ),
    undefined,
  );
  assert.match(warnings[0]!, /nope/);
});

test("secrets are masked and long content is cut", () => {
  const text = String(redact({ password: "hunter2", note: "key sk-abcdefghijklmnop1234" }));
  assert.doesNotMatch(text, /hunter2|sk-abc/);
  assert.match(String(redact("x".repeat(20_000))), /truncated/);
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
  workspace.telemetry = await otlpTelemetry(
    { endpoint: "http://localhost:1", captureContent, backend: "otlp" },
    { sessionId: "s1", taskId: () => workspace.activeTaskId },
    exporter as unknown as Parameters<typeof otlpTelemetry>[2],
  );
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

test("the turn is an agent invocation and the task change carries its facts", async () => {
  const spans = await traced(false);
  assert.equal(spans.find((s) => s.name === "turn")!.attributes["gen_ai.operation.name"], "invoke_agent");
  const created = spans.find((s) => s.name === "task created")!.attributes;
  assert.equal(created["weldon.task.id"], "T-0001");
});

test("content is sent only when allowed", async () => {
  const spans = await traced(true);
  const turn = spans.find((s) => s.name === "turn")!.attributes;
  assert.match(String(turn["gen_ai.input.messages"]), /Private request/);
  assert.match(String(turn["gen_ai.output.messages"]), /Private answer/);
});
