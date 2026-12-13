// Port: the language model. Its message shapes are pi-ai's, taken as types only.
import type { AssistantMessage, Message, Tool } from "@earendil-works/pi-ai";

export type { AssistantMessage, Message, Tool as ToolDefinition };

export type ModelEvent = { type: "text"; delta: string } | { type: "done"; message: AssistantMessage };

export interface ModelProvider {
  /** In tokens. Without it the conversation is never summarized. */
  contextWindow?: number;
  stream(request: {
    system: string;
    messages: Message[];
    tools: Tool[];
    signal: AbortSignal;
  }): AsyncIterable<ModelEvent>;
}

/** The model in use, which the user can change during a conversation. */
export interface ActiveModel {
  /** "<provider>/<model-id>". */
  readonly name: string;
  readonly provider: ModelProvider;
  /** Names of the models that have credentials configured. */
  available(): Promise<string[]>;
  /** Throws, keeping the current one, when the model is unknown or has no credentials. */
  use(name: string): Promise<void>;
}
