// Sends the steps as OpenTelemetry traces (OTLP over HTTP) to any backend that accepts them.
// The OpenTelemetry libraries are only loaded when the user turned this on.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Span } from "@opentelemetry/api";
import type { SpanExporter } from "@opentelemetry/sdk-trace-base";
import { parse } from "yaml";
import { attr, type Content, type Telemetry } from "../../../ports/telemetry.ts";
import { redact } from "./redaction.ts";

export interface TelemetrySettings {
  /** Base URL of the collector; `/v1/traces` is added if missing. */
  endpoint: string;
  /** Sent as `Authorization: Bearer`. */
  apiKey?: string;
  captureContent: boolean;
  /** Which adapter of the Telemetry port to use. */
  backend: "otlp" | "memtrace";
}

const DEFAULT_ENDPOINTS = {
  otlp: "http://localhost:4318",
  memtrace: "http://localhost:8080/api/v1/ingest",
};

/**
 * Read from the user's configuration only, so that a repository cannot decide where data goes.
 * Undefined unless `telemetry.enabled` is true.
 */
export function telemetrySettings(
  home = homedir(),
  env = process.env,
  warn: (text: string) => void = console.warn,
): TelemetrySettings | undefined {
  const path = join(home, ".weldon", "config.yaml");
  const file = existsSync(path) ? parse(readFileSync(path, "utf8")) : undefined;
  if (file?.memtrace && !file.telemetry)
    warn("`memtrace:` in ~/.weldon/config.yaml is no longer read; use `telemetry:` (see the README).");
  const config = file?.telemetry;
  if (config?.backend !== undefined && !["otlp", "memtrace"].includes(config.backend))
    return void warn(
      `Unknown telemetry backend "${config.backend}": use "otlp" or "memtrace". Nothing will be sent.`,
    );
  if (config?.enabled !== true) return;
  const backend: TelemetrySettings["backend"] = config.backend ?? "memtrace";
  // MemTrace always needs the key of its experiment; a generic collector may not.
  const variable: string | undefined =
    config.api_key_env ?? (backend === "memtrace" ? "MEMTRACE_API_KEY" : undefined);
  const apiKey = variable ? env[variable] : undefined;
  if (variable && !apiKey)
    return void warn(
      `Telemetry is enabled but ${variable} is not set (add it to ~/.weldon/.env): nothing will be sent.`,
    );
  return {
    endpoint: config.endpoint ?? DEFAULT_ENDPOINTS[backend],
    apiKey,
    // Messages, code and outputs stay out unless the user asks for them.
    captureContent: config.capture_content === true,
    backend,
  };
}

interface Context {
  sessionId: string;
  taskId: () => string | undefined;
  /** Commit of the folder Weldon started in. */
  revision?: string;
}

export async function otlpTelemetry(
  settings: TelemetrySettings,
  context: Context,
  spanExporter?: SpanExporter,
): Promise<Telemetry> {
  const { ROOT_CONTEXT, SpanStatusCode, trace } = await import("@opentelemetry/api");
  const { resourceFromAttributes } = await import("@opentelemetry/resources");
  const { BasicTracerProvider, BatchSpanProcessor, SimpleSpanProcessor } = await import(
    "@opentelemetry/sdk-trace-base"
  );
  const { OTLPTraceExporter } = await import("@opentelemetry/exporter-trace-otlp-proto");

  const base = settings.endpoint.replace(/\/+$/, "");
  const exporter =
    spanExporter ??
    new OTLPTraceExporter({
      url: base.endsWith("/v1/traces") ? base : `${base}/v1/traces`,
      headers: settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {},
      timeoutMillis: 5000,
    });
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({
      "service.name": "weldon",
      ...(context.revision && { "vcs.ref.head.revision": context.revision }),
    }),
    // A replaced exporter (in tests) receives each span as it ends.
    spanProcessors: [spanExporter ? new SimpleSpanProcessor(exporter) : new BatchSpanProcessor(exporter)],
  });
  const tracer = provider.getTracer("weldon");

  const captured = (content: Content = {}) =>
    settings.captureContent
      ? Object.fromEntries(Object.entries(content).map(([name, value]) => [name, redact(value)]))
      : {};

  let turn: Span | undefined;
  return {
    start(kind, name, content) {
      const span = tracer.startSpan(name, {}, turn ? trace.setSpan(ROOT_CONTEXT, turn) : ROOT_CONTEXT);
      if (kind === "turn") turn = span;
      // Backends list each trace of a conversation as one of its turns, so steps outside a turn do not join it.
      const conversation = turn ? context.sessionId : undefined;
      const input = captured(content);
      return ({ failed, attributes, content } = {}) => {
        span.setAttributes({
          [attr.conversationId]: conversation,
          [attr.sessionId]: context.sessionId,
          [attr.taskId]: context.taskId(),
          ...input,
          ...captured(content),
          ...attributes,
        });
        // A fixed text: real error messages can quote code or paths.
        if (failed) span.setStatus({ code: SpanStatusCode.ERROR, message: `${name} failed` });
        span.end();
        if (turn === span) turn = undefined;
      };
    },
    // Losing traces must not break the exit.
    close: () => provider.shutdown().catch(() => {}),
  };
}
