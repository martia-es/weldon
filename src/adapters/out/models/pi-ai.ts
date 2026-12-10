// The only module that imports pi-ai at runtime.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createProvider, type Model, type Models } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { parse } from "yaml";
import type { ActiveModel, ModelProvider } from "../../../application/models/language-model.ts";
import type { ModelCatalog } from "../../../application/models/model-catalog.ts";

/** A passing failure of the provider (overload, rate limit, network) must not lose the turn. */
const MAX_RETRIES = 3;

export function piProvider(models: Models, model: Model<string>): ModelProvider {
  return {
    contextWindow: model.contextWindow,
    async *stream({ system, messages, tools, signal }) {
      for await (const event of models.streamSimple(
        model,
        { systemPrompt: system, messages, tools },
        { signal, maxRetries: MAX_RETRIES },
      )) {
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
  providers?: Record<
    string,
    { base_url: string; api_key_env?: string; context_window?: number; max_tokens?: number }
  >;
}

const catalogModels = (providerId: string) =>
  builtinModels().getModels(providerId as Parameters<ReturnType<typeof builtinModels>["getModels"]>[0]);

/** Sends one tiny request with the saved configuration. Returns the error, if any. */
async function testModel(home = homedir()): Promise<string | undefined> {
  try {
    const { provider } = loadProvider(home);
    const request = {
      system: "Reply with OK.",
      messages: [{ role: "user" as const, content: "OK?", timestamp: Date.now() }],
      tools: [],
      signal: AbortSignal.timeout(30_000),
    };
    for await (const event of provider.stream(request)) {
      if (event.type === "done" && ["error", "aborted"].includes(event.message.stopReason)) {
        return event.message.errorMessage ?? "No answer from the model";
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const splitName = (name: string): [provider: string, id: string] => [
  name.slice(0, name.indexOf("/")),
  name.slice(name.indexOf("/") + 1),
];

/** The catalog plus the user's own servers, with the models of theirs that are named. */
function loadModels(home: string, wanted?: string) {
  // Keys can live here, outside any repository. Variables already set take precedence.
  const envFile = join(home, ".weldon", ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const path = join(home, ".weldon", "config.yaml");
  const config: Config = existsSync(path) ? (parse(readFileSync(path, "utf8")) ?? {}) : {};
  const configured = process.env.WELDON_MODEL ?? config.model;
  const named = [...new Set([configured, wanted].filter((name) => name !== undefined))];

  const models = builtinModels();
  for (const [providerId, custom] of Object.entries(config.providers ?? {})) {
    const ids = named
      .map(splitName)
      .filter(([provider]) => provider === providerId)
      .map(([, id]) => id);
    models.setProvider(
      createProvider({
        id: providerId,
        auth: {
          apiKey: {
            name: providerId,
            resolve: async () => ({
              auth: { apiKey: (custom.api_key_env && process.env[custom.api_key_env]) || "local" },
            }),
          },
        },
        models: ids.map((id) => ({
          id,
          name: id,
          api: "openai-completions" as const,
          provider: providerId,
          baseUrl: custom.base_url,
          input: ["text" as const],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          reasoning: false,
          contextWindow: custom.context_window ?? 32_000,
          maxTokens: custom.max_tokens ?? 4_096,
        })),
        api: openAICompletionsApi(),
      }),
    );
  }
  return { models, configured, path };
}

/** Without `wanted`, the configured model. */
export function loadProvider(home = homedir(), wanted?: string): { provider: ModelProvider; name: string } {
  const { models, configured, path } = loadModels(home, wanted);
  const name = wanted ?? configured;
  if (!name?.includes("/"))
    throw new Error(
      `No model configured. Run "weldon setup", or set "model: <provider>/<model-id>" in ${path}`,
    );
  const model = models.getModel(...splitName(name));
  if (!model) throw new Error(`Unknown model: ${name}`);
  return { provider: piProvider(models, model), name };
}

export function activeModel(home = homedir()): ActiveModel {
  let current = loadProvider(home);
  return {
    get name() {
      return current.name;
    },
    get provider() {
      return current.provider;
    },
    async available() {
      const found = await loadModels(home, current.name).models.getAvailable();
      return found.map((model) => `${model.provider}/${model.id}`);
    },
    async use(name) {
      const next = loadProvider(home, name);
      const [providerId] = splitName(name);
      if (!(await loadModels(home, name).models.checkAuth(providerId))) {
        throw new Error(`No API key for ${providerId}. Add it with "weldon setup".`);
      }
      current = next;
    },
  };
}

export const piCatalog = (home = homedir()): ModelCatalog => ({
  models: catalogModels,
  test: () => testModel(home),
});
