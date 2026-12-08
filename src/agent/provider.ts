// The only module that imports pi-ai at runtime.
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createProvider, type AssistantMessage, type Message, type Model, type Models, type Tool } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { parse } from "yaml";

export type { AssistantMessage, Message, Tool as ToolSpec };

export type ModelEvent = { type: "text"; delta: string } | { type: "done"; message: AssistantMessage };

export interface ModelProvider {
  /** In tokens. Without it the conversation is never summarized. */
  contextWindow?: number;
  stream(request: { system: string; messages: Message[]; tools: Tool[]; signal: AbortSignal }): AsyncIterable<ModelEvent>;
}

export function piProvider(models: Models, model: Model<string>): ModelProvider {
  return {
    contextWindow: model.contextWindow,
    async *stream({ system, messages, tools, signal }) {
      for await (const event of models.streamSimple(model, { systemPrompt: system, messages, tools }, { signal })) {
        if (event.type === "text_delta") yield { type: "text", delta: event.delta };
        else if (event.type === "done") yield { type: "done", message: event.message };
        else if (event.type === "error") yield { type: "done", message: event.error };
      }
    },
  };
}

interface Config {
  model?: string;
  /** Custom OpenAI-compatible servers (Ollama, vLLM...). */
  providers?: Record<string, { base_url: string; api_key_env?: string; context_window?: number; max_tokens?: number }>;
}

export const catalogModels = (providerId: string) => builtinModels().getModels(providerId as Parameters<ReturnType<typeof builtinModels>["getModels"]>[0]);

/** Sends one tiny request with the saved configuration. Returns the error, if any. */
export async function testModel(home = homedir()): Promise<string | undefined> {
  try {
    const { provider } = loadProvider(home);
    const request = { system: "Reply with OK.", messages: [{ role: "user" as const, content: "OK?", timestamp: Date.now() }], tools: [], signal: AbortSignal.timeout(30_000) };
    for await (const event of provider.stream(request)) {
      if (event.type === "done" && ["error", "aborted"].includes(event.message.stopReason)) {
        return event.message.errorMessage ?? "No answer from the model";
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function loadProvider(home = homedir()): { provider: ModelProvider; name: string } {
  // Keys can live here, outside any repository. Variables already set take precedence.
  const envFile = join(home, ".weldon", ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const path = join(home, ".weldon", "config.yaml");
  const config: Config = existsSync(path) ? (parse(readFileSync(path, "utf8")) ?? {}) : {};
  const name = process.env.WELDON_MODEL ?? config.model;
  if (!name?.includes("/")) throw new Error(`No model configured. Run "weldon setup", or set "model: <provider>/<model-id>" in ${path}`);
  const providerId = name.slice(0, name.indexOf("/"));
  const modelId = name.slice(providerId.length + 1);

  const models = builtinModels();
  const custom = config.providers?.[providerId];
  if (custom) {
    models.setProvider(
      createProvider({
        id: providerId,
        auth: {
          apiKey: {
            name: providerId,
            resolve: async () => ({ auth: { apiKey: (custom.api_key_env && process.env[custom.api_key_env]) || "local" } }),
          },
        },
        models: [
          {
            id: modelId,
            name: modelId,
            api: "openai-completions",
            provider: providerId,
            baseUrl: custom.base_url,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            reasoning: false,
            contextWindow: custom.context_window ?? 32_000,
            maxTokens: custom.max_tokens ?? 4_096,
          },
        ],
        api: openAICompletionsApi(),
      }),
    );
  }
  const model = models.getModel(providerId, modelId);
  if (!model) throw new Error(`Unknown model: ${name}`);
  return { provider: piProvider(models, model), name };
}
