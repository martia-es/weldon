// Port: the language model. Its message shapes are pi-ai's, taken as types only.
import type { AssistantMessage, Message, Tool } from "@earendil-works/pi-ai";

export type { AssistantMessage, Message, Tool as ToolSpec };

export type ModelEvent = { type: "text"; delta: string } | { type: "done"; message: AssistantMessage };

export interface ModelProvider {
  /** In tokens. Without it the conversation is never summarized. */
  contextWindow?: number;
  stream(request: { system: string; messages: Message[]; tools: Tool[]; signal: AbortSignal }): AsyncIterable<ModelEvent>;
}
