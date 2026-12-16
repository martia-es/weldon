// Port: where what the harness does is reported. Absent unless the user turns it on.

export type StepKind = "turn" | "model" | "tool" | "check" | "task";

/** Attribute names: OpenTelemetry's own conventions (`gen_ai.*`, `vcs.*`, `process.*`), `weldon.*` for what they do not cover. See docs/design/08-telemetry-standard.md. */
export const attr = {
  conversationId: "gen_ai.conversation.id",
  sessionId: "weldon.session.id",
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
  exitCode: "process.exit.code",
  revision: "vcs.ref.head.revision",
  containerId: "container.id",
  containerName: "container.name",
  containerImage: "container.image.name",
  branch: "vcs.ref.head.name",
  changeId: "vcs.change.id",
  checkName: "weldon.check.name",
  checkCommand: "weldon.check.command",
  transitionFrom: "weldon.transition.from",
  transitionTo: "weldon.transition.to",
  transitionUnmet: "weldon.transition.unmet",
  approvalKind: "weldon.approval.kind",
  approvalDecision: "weldon.approval.decision",
  approvalBy: "weldon.approval.by",
  approvalRevision: "weldon.approval.revision",
  approvalReason: "weldon.approval.reason",
  sandboxKind: "weldon.sandbox.kind",
  sandboxNetwork: "weldon.sandbox.network",
  sandboxNetworkAllowed: "weldon.sandbox.network_allowed",
  sandboxDenied: "weldon.sandbox.denied",
  sandboxEvent: "weldon.sandbox.event",
  sandboxCached: "weldon.sandbox.cached",
  changeFiles: "weldon.change.files",
  changeInScope: "weldon.change.in_scope",
  changeOutside: "weldon.change.outside",
  deliveryMode: "weldon.delivery.mode",
  deliveryPublished: "weldon.delivery.published",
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
