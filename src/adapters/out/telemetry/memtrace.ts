// Adapter of the Telemetry port for MemTrace, through its SDK. The SDK is only loaded when the user chose it.
import type { InitOptions, StepType } from "@memtrace-ai/sdk";
import { attr, type Content, type StepKind, type Telemetry } from "../../../ports/telemetry.ts";
import type { TelemetrySettings } from "./otlp.ts";

const STEP_TYPES: Record<StepKind, StepType> = {
  turn: "agent",
  model: "llm",
  tool: "tool",
  check: "chain",
  task: "chain",
};

/** MemTrace shows these for steps that have no standard `gen_ai.*` name: the port only speaks OpenTelemetry. */
const MEMTRACE_NAMES: Record<string, string> = {
  [attr.inputMessages]: "memtrace.input",
  [attr.outputMessages]: "memtrace.output",
};

export async function memtraceTelemetry(
  settings: TelemetrySettings,
  context: { sessionId: string; taskId: () => string | undefined; revision?: string },
  spanExporter?: InitOptions["spanExporter"],
): Promise<Telemetry> {
  const sdk = await import("@memtrace-ai/sdk");
  sdk.initTracer({
    serviceName: "weldon",
    endpoint: settings.endpoint,
    headers: settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {},
    spanExporter,
  });

  // Content is dropped unless the user allowed it (`capture_content`); otherwise the SDK masks and bounds it.
  const captured = (kind: StepKind, content: Content = {}) =>
    settings.captureContent
      ? Object.fromEntries(
          Object.entries(content).map(([name, value]) => [
            kind === "model" || kind === "tool" ? name : (MEMTRACE_NAMES[name] ?? name),
            sdk.capture(value),
          ]),
        )
      : {};

  let turn: string | undefined;
  return {
    start(kind, name, content) {
      const id = sdk.startRun(name, STEP_TYPES[kind], { parentRunId: turn });
      if (kind === "turn") turn = id;
      // MemTrace lists each trace of a conversation as one of its turns, so steps outside a turn do not join it.
      const conversation = turn ? context.sessionId : undefined;
      const input = captured(kind, content);
      return ({ failed, attributes, content } = {}) => {
        sdk.endRun(id, {
          // A fixed text: real error messages can quote code or paths.
          error: failed ? new Error(`${name} failed`) : undefined,
          attributes: {
            [attr.conversationId]: conversation,
            [attr.sessionId]: context.sessionId,
            [attr.taskId]: context.taskId(),
            "vcs.ref.head.revision": context.revision,
            ...input,
            ...captured(kind, content),
            ...attributes,
          },
        });
        if (turn === id) turn = undefined;
      };
    },
    close: () => sdk.shutdown(),
  };
}
