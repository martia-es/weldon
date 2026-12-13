// Port: where what the harness does is reported. Absent unless the user turns it on.

export type StepKind = "turn" | "model" | "tool" | "check" | "task";

/** Attribute names: OpenTelemetry's GenAI conventions (`gen_ai.*`), `weldon.*` for what they do not cover. */
export const attr = {
  toolName: "gen_ai.tool.name",
  toolArguments: "gen_ai.tool.call.arguments",
  toolResult: "gen_ai.tool.call.result",
  inputMessages: "gen_ai.input.messages",
  outputMessages: "gen_ai.output.messages",
  operation: "gen_ai.operation.name",
  provider: "gen_ai.provider.name",
  model: "gen_ai.request.model",
  inputTokens: "gen_ai.usage.input_tokens",
  outputTokens: "gen_ai.usage.output_tokens",
  totalTokens: "gen_ai.usage.total_tokens",
  finishReasons: "gen_ai.response.finish_reasons",
  costUsd: "weldon.cost_usd",
  taskId: "weldon.task.id",
  taskType: "weldon.task.type",
  taskStatus: "weldon.task.status",
  checkExitCode: "weldon.check.exit_code",
  /** Shown by MemTrace for steps that have no standard name, such as a turn or a check. */
  input: "memtrace.input",
  output: "memtrace.output",
} as const;

/** Facts about a step, never content: they are always sent. */
export type Attributes = Record<string, string | number | boolean | string[]>;

/** Content, such as code or messages, by attribute name: sent only if the user allows it. */
export type Content = Record<string, unknown>;

export interface StepResult {
  failed?: boolean;
  attributes?: Attributes;
  content?: Content;
}

export interface Telemetry {
  /** Opens a step; call the result to close it. Never throws. */
  start(kind: StepKind, name: string, content?: Content): (result?: StepResult) => void;
  /** Sends what is pending. */
  close(): Promise<void>;
}
