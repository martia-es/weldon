// `weldon setup`: first-time configuration of the model, the API key and a personal methodology.
import { serializeMethodology } from "../core/workflow/methodology.ts";
import { buildMethodology } from "./init.ts";
import type { Prompter } from "./prompter.ts";

/** Port: the user's own configuration, outside any project. */
export interface UserSettings {
  /** Where each thing is saved, to tell the user. */
  paths: { dir: string; keys: string; personal: string };
  savedKeys(): Record<string, string | undefined>;
  /** `local` describes a server of the user's own. */
  saveModel(model: string, local?: { base_url: string; api_key_env?: string }): void;
  saveKey(name: string, key: string): void;
  hasPersonalMethodology(): boolean;
  writePersonalMethodology(content: string): void;
}

/** Port: what the setup needs to know about models. */
export interface ModelCatalog {
  models(providerId: string): readonly { id: string; cost: { input: number; output: number } }[];
  /** Tries the saved configuration. Returns the error, if any. */
  test(): Promise<string | undefined>;
}

// The first model of each list is the suggested one.
const PROVIDERS = [
  { id: "anthropic", label: "Anthropic (Claude)", keyEnv: "ANTHROPIC_API_KEY", keyUrl: "https://console.anthropic.com/settings/keys", models: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"] },
  { id: "openai", label: "OpenAI (GPT)", keyEnv: "OPENAI_API_KEY", keyUrl: "https://platform.openai.com/api-keys", models: ["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"] },
  { id: "google", label: "Google (Gemini)", keyEnv: "GEMINI_API_KEY", keyUrl: "https://aistudio.google.com/apikey", models: ["gemini-4-argon", "gemini-3.8-flash", "gemini-3.5-flash-lite"] },
  { id: "openrouter", label: "OpenRouter (many vendors, one key)", keyEnv: "OPENROUTER_API_KEY", keyUrl: "https://openrouter.ai/keys", models: ["anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5", "openai/gpt-6.2-sol"] },
];

async function askKey(prompt: Prompter, name: string, current: string | undefined, optional = false): Promise<string | undefined> {
  if (current && (await prompt.confirm(`\n${name} is already saved. Keep it?`))) return undefined;
  for (;;) {
    const key = await prompt.secret(`${name}${optional ? ", Enter if the server needs none" : ""}`);
    if (!key && optional) return undefined;
    if (key && !/[\s#"']/.test(key)) return key;
    prompt.say("A key cannot be empty or contain spaces, quotes or #.");
  }
}

interface ModelChoice {
  /** As saved: "<provider>/<model-id>". */
  model: string;
  keyName: string;
  /** Where to create a key; absent for a server of the user's own, which may need none. */
  keyUrl?: string;
  baseUrl?: string;
}

async function chooseHostedModel(prompt: Prompter, catalogue: ModelCatalog, provider: (typeof PROVIDERS)[number]): Promise<ModelChoice> {
  const catalog = catalogue.models(provider.id);
  const price = (id: string) => {
    const found = catalog.find((m) => m.id === id);
    return found && `$${found.cost.input} input / $${found.cost.output} output per million tokens`;
  };
  let id = await prompt.choose("Step 2 of 3. Which model? (you pay the provider per use)", [
    ...provider.models.filter(price).map((m) => ({ value: m, label: m, hint: price(m) })),
    { value: "", label: "Another model", hint: "Type its id." },
  ]);
  while (!catalog.some((m) => m.id === id)) {
    id = await prompt.input(`Model id (e.g. ${provider.models[0]})`);
  }
  return { model: `${provider.id}/${id}`, keyName: provider.keyEnv, keyUrl: provider.keyUrl };
}

async function chooseLocalModel(prompt: Prompter): Promise<ModelChoice> {
  prompt.say("\nStep 2 of 3. Your local server.");
  const baseUrl = await prompt.input("Server URL", "http://localhost:11434/v1");
  let id = "";
  while (!id) id = await prompt.input("Model name, as the server lists it (e.g. from `ollama list`)");
  return { model: `local/${id}`, keyName: "LOCAL_API_KEY", baseUrl };
}

async function chooseModel(prompt: Prompter, catalogue: ModelCatalog): Promise<ModelChoice> {
  const providerId = await prompt.choose("Step 1 of 3. Who runs the model?", [
    ...PROVIDERS.map((p) => ({ value: p.id, label: p.label, hint: `Needs an API key: ${p.keyUrl}` })),
    { value: "local", label: "Local server (Ollama, vLLM...)", hint: "Any OpenAI-compatible server. The model must support tool calling." },
  ]);
  const hosted = PROVIDERS.find((p) => p.id === providerId);
  return hosted ? chooseHostedModel(prompt, catalogue, hosted) : chooseLocalModel(prompt);
}

/** Asks for the key and saves it with the model. */
async function saveChoice(prompt: Prompter, settings: UserSettings, { model, keyName, keyUrl, baseUrl }: ModelChoice, env: NodeJS.ProcessEnv): Promise<void> {
  const saved = settings.savedKeys();
  if (keyUrl) prompt.say(`\nCreate a key at ${keyUrl}. It is saved in ${settings.paths.keys}, readable only by you.`);
  const key = await askKey(prompt, keyName, saved[keyName], !keyUrl);

  const hasKey = Boolean(key || saved[keyName]);
  settings.saveModel(model, baseUrl ? { base_url: baseUrl, ...(hasKey ? { api_key_env: keyName } : {}) } : undefined);
  if (key) settings.saveKey(keyName, key);
  prompt.say(`\nSaved: ${model}`);

  // Variables already set win over the file, so say it instead of failing later.
  if (env.WELDON_MODEL) prompt.say("Note: WELDON_MODEL is set in your shell and overrides this model.");
  if (key && env[keyName] && env[keyName] !== key) {
    prompt.say(`Note: ${keyName} is set in your shell and overrides the saved key.`);
  }
}

async function offerTest(prompt: Prompter, catalogue: ModelCatalog): Promise<void> {
  if (!(await prompt.confirm("Send a short test message to check it works? (costs a fraction of a cent)"))) return;
  const error = await catalogue.test();
  prompt.say(error ? `The test failed: ${error}\nRun "weldon setup" again to fix it.` : "It works.");
}

async function offerPersonalMethodology(prompt: Prompter, settings: UserSettings): Promise<void> {
  prompt.say("\nStep 3 of 3. Methodology: the conditions a task must meet to move forward.");
  const exists = settings.hasPersonalMethodology();
  const create = await prompt.choose("Do you want a personal methodology to reuse across projects?", [
    { value: false, label: exists ? "Keep the current one" : "Not now", hint: "You can choose per project with \"weldon init\"." },
    { value: true, label: exists ? "Replace it" : "Create it", hint: "A few yes/no questions." },
  ]);
  if (!create) return;
  settings.writePersonalMethodology(serializeMethodology(await buildMethodology(prompt)));
  prompt.say(`Wrote ${settings.paths.personal}`);
}

export async function runSetup(prompt: Prompter, settings: UserSettings, catalogue: ModelCatalog, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  prompt.say("Welcome to Weldon. This takes about two minutes and can be repeated with \"weldon setup\".");
  prompt.say(`Everything is stored in ${settings.paths.dir}, outside your projects.`);
  await saveChoice(prompt, settings, await chooseModel(prompt, catalogue), env);
  await offerTest(prompt, catalogue);
  await offerPersonalMethodology(prompt, settings);
  prompt.say('\nAll set. Go to a project folder, run "weldon init" and then "weldon".');
}
