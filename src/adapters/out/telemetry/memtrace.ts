// Sends the steps to MemTrace. Its SDK is only loaded when the user turned this on.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { InitOptions, StepType } from "@memtrace-ai/sdk";
import { parse } from "yaml";
import type { StepKind, Telemetry } from "../../../application/telemetry/telemetry.ts";

export interface MemTraceSettings {
  endpoint: string;
  apiKey: string;
  captureContent: boolean;
}

const DEFAULT_ENDPOINT = "http://localhost:8080/api/v1/ingest";
const STEP_TYPES: Record<StepKind, StepType> = {
  turn: "agent",
  model: "llm",
  tool: "tool",
  check: "chain",
  task: "chain",
};

/**
 * Read from the user's configuration only, so that a repository cannot decide where data goes.
 * Undefined unless `memtrace.enabled` is true.
 */
export function memtraceSettings(
  home = homedir(),
  env = process.env,
  warn: (text: string) => void = console.warn,
): MemTraceSettings | undefined {
  const path = join(home, ".weldon", "config.yaml");
  const config = existsSync(path) ? parse(readFileSync(path, "utf8"))?.memtrace : undefined;
  if (config?.enabled !== true) return;
  const variable: string = config.api_key_env ?? "MEMTRACE_API_KEY";
  const apiKey = env[variable];
  if (!apiKey)
    return void warn(
      `MemTrace is enabled but ${variable} is not set (add it to ~/.weldon/.env): nothing will be sent.`,
    );
  return {
    endpoint: config.endpoint ?? DEFAULT_ENDPOINT,
    apiKey,
    captureContent: config.capture_content === true,
  };
}

export async function memtraceTelemetry(
  settings: MemTraceSettings,
  context: { sessionId: string; taskId: () => string | undefined },
  spanExporter?: InitOptions["spanExporter"],
): Promise<Telemetry> {
  const sdk = await import("@memtrace-ai/sdk");
  // The SDK reads this from the environment, once. Restored so that commands do not inherit it.
  const previous = process.env.MEMTRACE_CAPTURE_CONTENT;
  process.env.MEMTRACE_CAPTURE_CONTENT = String(settings.captureContent);
  sdk.initTracer({
    serviceName: "weldon",
    endpoint: settings.endpoint,
    headers: { authorization: `Bearer ${settings.apiKey}` },
    spanExporter,
  });
  if (previous === undefined) delete process.env.MEMTRACE_CAPTURE_CONTENT;
  else process.env.MEMTRACE_CAPTURE_CONTENT = previous;

  let turn: string | undefined;
  return {
    start(kind, name, input) {
      const id = sdk.startRun(name, STEP_TYPES[kind], { parentRunId: turn });
      if (kind === "turn") turn = id;
      // MemTrace lists each trace of a conversation as one of its turns, so steps outside a turn do not join it.
      const conversation = turn ? context.sessionId : undefined;
      const inputText = sdk.capture(input);
      return ({ failed, data, usage, output } = {}) => {
        const outputText = sdk.capture(output);
        const content =
          kind === "tool"
            ? {
                [sdk.sc.GEN_AI_TOOL_NAME]: name,
                [sdk.sc.GEN_AI_TOOL_CALL_ARGUMENTS]: inputText,
                [sdk.sc.GEN_AI_TOOL_CALL_RESULT]: outputText,
              }
            : kind === "model"
              ? { [sdk.sc.GEN_AI_INPUT_MESSAGES]: inputText, [sdk.sc.GEN_AI_OUTPUT_MESSAGES]: outputText }
              : { [sdk.sc.MEMTRACE_INPUT]: inputText, [sdk.sc.MEMTRACE_OUTPUT]: outputText };
        const model = usage && {
          ...sdk.llmAttributes({
            provider: usage.provider,
            model: usage.model,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            finishReasons: [usage.stopReason],
          }),
          "weldon.cost_usd": usage.cost,
        };
        sdk.endRun(id, {
          // A fixed text: real error messages can quote code or paths.
          error: failed ? new Error(`${name} failed`) : undefined,
          attributes: {
            [sdk.sc.GEN_AI_CONVERSATION_ID]: conversation,
            "weldon.session.id": context.sessionId,
            "weldon.task.id": context.taskId(),
            ...model,
            ...content,
            ...data,
          },
        });
        if (turn === id) turn = undefined;
      };
    },
    close: () => sdk.shutdown(),
  };
}
