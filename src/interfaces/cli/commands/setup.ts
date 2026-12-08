// `weldon setup`: first-time configuration of the model, the API key and a personal methodology.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parseDocument } from "yaml";
import { buildMethodology, serializeMethodology } from "./init.ts";
import type { Prompter } from "../ui/prompt.ts";
import { catalogModels, testModel } from "../../../adapters/model/pi-ai.ts";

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

function saveKey(path: string, name: string, key: string): void {
  const lines = existsSync(path) ? readFileSync(path, "utf8").split("\n") : [];
  const kept = lines.filter((line) => line.trim() && !new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(line));
  writeFileSync(path, [...kept, `${name}=${key}`, ""].join("\n"), { mode: 0o600 });
  chmodSync(path, 0o600);
}

export async function runSetup(prompt: Prompter, home = homedir(), test = testModel): Promise<void> {
  const dir = join(home, ".weldon");
  const envPath = join(dir, ".env");
  const configPath = join(dir, "config.yaml");
  const saved = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};

  prompt.say("Welcome to Weldon. This takes about two minutes and can be repeated with \"weldon setup\".");
  prompt.say(`Everything is stored in ${dir}, outside your projects.`);

  const providerId = await prompt.choose("Step 1 of 3. Who runs the model?", [
    ...PROVIDERS.map((p) => ({ value: p.id, label: p.label, hint: `Needs an API key: ${p.keyUrl}` })),
    { value: "local", label: "Local server (Ollama, vLLM...)", hint: "Any OpenAI-compatible server. The model must support tool calling." },
  ]);

  let model: string;
  let keyName: string | undefined;
  let baseUrl: string | undefined;
  const known = PROVIDERS.find((p) => p.id === providerId);
  if (known) {
    const catalog = catalogModels(known.id);
    const price = (id: string) => {
      const found = catalog.find((m) => m.id === id);
      return found && `$${found.cost.input} input / $${found.cost.output} output per million tokens`;
    };
    let id = await prompt.choose("Step 2 of 3. Which model? (you pay the provider per use)", [
      ...known.models.filter(price).map((m) => ({ value: m, label: m, hint: price(m) })),
      { value: "", label: "Another model", hint: "Type its id." },
    ]);
    while (!catalog.some((m) => m.id === id)) {
      id = await prompt.input(`Model id (e.g. ${known.models[0]})`);
    }
    model = `${known.id}/${id}`;
    keyName = known.keyEnv;
  } else {
    prompt.say("\nStep 2 of 3. Your local server.");
    baseUrl = await prompt.input("Server URL", "http://localhost:11434/v1");
    let id = "";
    while (!id) id = await prompt.input("Model name, as the server lists it (e.g. from `ollama list`)");
    model = `local/${id}`;
    keyName = "LOCAL_API_KEY";
  }

  if (known) prompt.say(`\nCreate a key at ${known.keyUrl}. It is saved in ${envPath}, readable only by you.`);
  const key = await askKey(prompt, keyName, saved[keyName], !known);

  mkdirSync(dir, { recursive: true });
  const config = parseDocument(existsSync(configPath) ? readFileSync(configPath, "utf8") : "");
  config.set("model", model);
  if (baseUrl) {
    const hasKey = Boolean(key || saved[keyName]);
    config.setIn(["providers", "local"], config.createNode({ base_url: baseUrl, ...(hasKey ? { api_key_env: keyName } : {}) }));
  }
  writeFileSync(configPath, config.toString());
  if (key) saveKey(envPath, keyName, key);
  prompt.say(`\nSaved: ${model}`);

  // Variables already set win over the file, so say it instead of failing later.
  if (process.env.WELDON_MODEL) prompt.say("Note: WELDON_MODEL is set in your shell and overrides this model.");
  if (key && process.env[keyName] && process.env[keyName] !== key) {
    prompt.say(`Note: ${keyName} is set in your shell and overrides the saved key.`);
  }
  if (await prompt.confirm("Send a short test message to check it works? (costs a fraction of a cent)")) {
    const error = await test(home);
    prompt.say(error ? `The test failed: ${error}\nRun "weldon setup" again to fix it.` : "It works.");
  }

  const personal = join(dir, "methodology.md");
  prompt.say("\nStep 3 of 3. Methodology: the conditions a task must meet to move forward.");
  const create = await prompt.choose(
    "Do you want a personal methodology to reuse across projects?",
    [
      { value: false, label: existsSync(personal) ? "Keep the current one" : "Not now", hint: "You can choose per project with \"weldon init\"." },
      { value: true, label: existsSync(personal) ? "Replace it" : "Create it", hint: "A few yes/no questions." },
    ],
  );
  if (create) {
    writeFileSync(personal, serializeMethodology(await buildMethodology(prompt)));
    prompt.say(`Wrote ${personal}`);
  }
  prompt.say('\nAll set. Go to a project folder, run "weldon init" and then "weldon".');
}
