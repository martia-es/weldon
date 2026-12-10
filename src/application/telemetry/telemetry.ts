// Port: where what the harness does is reported. Absent unless the user turns it on.

export type StepKind = "turn" | "model" | "tool" | "check" | "task";

export interface StepResult {
  failed?: boolean;
  /** Facts about the step, never content: they are always sent. */
  data?: Record<string, string | number | boolean>;
  usage?: {
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cost: number;
    stopReason: string;
  };
  /** Content, such as code or messages: sent only if the user allows it. */
  output?: unknown;
}

export interface Telemetry {
  /** Opens a step; call the result to close it. `input` is content. Never throws. */
  start(kind: StepKind, name: string, input?: unknown): (result?: StepResult) => void;
  /** Sends what is pending. */
  close(): Promise<void>;
}
