// Sends the steps to MemTrace. Its SDK is only loaded when the user turned this on.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { InitOptions, StepType } from "@memtrace-ai/sdk";
import { parse } from "yaml";
import { attr, type Content, type StepKind, type Telemetry } from "../../../ports/telemetry.ts";

export interface MemTraceSettings {
  endpoint: string;
  apiKey: string;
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
  };
}

export async function memtraceTelemetry(
  settings: MemTraceSettings,
  context: { sessionId: string; taskId: () => string | undefined },
  spanExporter?: InitOptions["spanExporter"],
): Promise<Telemetry> {
  const sdk = await import("@memtrace-ai/sdk");
  // Content is sent only if the user set MEMTRACE_CAPTURE_CONTENT=true in ~/.weldon/.env; the SDK reads it itself.
  sdk.initTracer({
    serviceName: "weldon",
    endpoint: settings.endpoint,
    headers: { authorization: `Bearer ${settings.apiKey}` },
    spanExporter,
  });

  // Content goes through the SDK's capture policy: masked, bounded, or dropped if the user did not allow it.
  const captured = (content: Content = {}) =>
    Object.fromEntries(Object.entries(content).map(([name, value]) => [name, sdk.capture(value)]));

  let turn: string | undefined;
  return {
    start(kind, name, content) {
      const id = sdk.startRun(name, STEP_TYPES[kind], { parentRunId: turn });
      if (kind === "turn") turn = id;
      // MemTrace lists each trace of a conversation as one of its turns, so steps outside a turn do not join it.
      const conversation = turn ? context.sessionId : undefined;
      const input = captured(content);
      return ({ failed, attributes, content } = {}) => {
        sdk.endRun(id, {
          // A fixed text: real error messages can quote code or paths.
          error: failed ? new Error(`${name} failed`) : undefined,
          attributes: {
            [sdk.sc.GEN_AI_CONVERSATION_ID]: conversation,
            "weldon.session.id": context.sessionId,
            [attr.taskId]: context.taskId(),
            ...input,
            ...captured(content),
            ...attributes,
          },
        });
        if (turn === id) turn = undefined;
      };
    },
    close: () => sdk.shutdown(),
  };
}
