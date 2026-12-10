// Reads a prompt from stdin and prints {"text", "cost"}. Used by optimize.py, so one provider configuration serves both.
import { readFileSync } from "node:fs";
import { loadProvider } from "../../src/adapters/out/models/pi-ai.ts";

const { provider } = loadProvider();
const content = readFileSync(0, "utf8");
const request = {
  system: "You improve system prompts.",
  messages: [{ role: "user" as const, content, timestamp: Date.now() }],
  tools: [],
  signal: AbortSignal.timeout(300_000),
};
for await (const event of provider.stream(request)) {
  if (event.type !== "done") continue;
  if (event.message.stopReason === "error") throw new Error(event.message.errorMessage);
  const text = event.message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  process.stdout.write(JSON.stringify({ text, cost: event.message.usage.cost.total }));
}
