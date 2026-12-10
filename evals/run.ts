// npm run eval -- --split train --repeat 3 --max-cost 2
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { loadProvider } from "../src/adapters/out/models/pi-ai.ts";
import { INSTRUCTIONS } from "../src/application/agent/system-prompt.ts";
import { CASES } from "./dataset/cases.ts";
import { type CaseResult, runCase } from "./lib/runner.ts";

const { values } = parseArgs({
  options: {
    split: { type: "string", default: "train" },
    case: { type: "string" },
    repeat: { type: "string", default: "1" },
    "max-cost": { type: "string" },
    instructions: { type: "string" },
    out: { type: "string" },
    /** Random but reproducible subset, to spend less. */
    sample: { type: "string" },
    /** Comma separated case ids. */
    ids: { type: "string" },
    concurrency: { type: "string", default: "4" },
  },
});
const maxCost = Number(values["max-cost"]);
if (!(maxCost > 0)) throw new Error("Set a budget in USD with --max-cost");

let cases = CASES.filter((c) =>
  values.case ? c.id === values.case : values.split === "all" || c.split === values.split,
);
const order = (id: string) => createHash("sha256").update(id).digest("hex");
if (values.sample)
  cases = [...cases].sort((a, b) => order(a.id).localeCompare(order(b.id))).slice(0, Number(values.sample));
if (values.ids)
  cases = values.ids
    .split(",")
    .map((id) => CASES.find((c) => c.id === id)!)
    .filter(Boolean);
if (cases.length === 0) throw new Error("No case matches");
const instructions = values.instructions ? readFileSync(values.instructions, "utf8") : INSTRUCTIONS;
const { provider, name } = loadProvider();
const results: CaseResult[] = [];
let cost = 0;
let failuresInARow = 0;
const out =
  values.out ?? join(import.meta.dirname, "results", `${new Date().toISOString().replace(/:/g, "-")}.json`);
mkdirSync(dirname(out), { recursive: true });

const queue = Array.from({ length: Number(values.repeat) }, () => cases).flat();
async function worker(): Promise<void> {
  // Checked before starting a case, so the cases already running can go over.
  for (let item = queue.shift(); item && cost < maxCost && failuresInARow < 8; item = queue.shift()) {
    const result = await runCase(item, provider, { instructions, judge: provider });
    results.push(result);
    // Saved as it goes, so an interrupted run is not lost.
    appendFileSync(`${out}l`, `${JSON.stringify(result)}\n`);
    failuresInARow = result.error ? failuresInARow + 1 : 0;
    cost += result.cost;
    const mark = (ok: boolean) => (ok ? "✔" : "✘");
    console.log(
      `${item.id.padEnd(30)} doubts ${mark(result.doubts)} criteria ${mark(result.criteria)} no-extras ${mark(result.noExtras)} ` +
        `score ${result.score} ($${cost.toFixed(3)})${result.error ? ` ERROR: ${result.error}` : ""}`,
    );
  }
}
await Promise.all(Array.from({ length: Number(values.concurrency) }, worker));
if (cost >= maxCost) console.log(`Budget of $${maxCost} reached: stopped.`);
if (failuresInARow >= 8) console.log("Stopped after 8 failures in a row: check the API key and model.");

const valid = results.filter((r) => !r.error);
const mean = (pick: (r: CaseResult) => number) =>
  valid.length ? valid.reduce((s, r) => s + pick(r), 0) / valid.length : 0;
const summary = {
  model: name,
  split: values.split,
  runs: valid.length,
  errors: results.length - valid.length,
  doubts: mean((r) => Number(r.doubts)),
  criteria: mean((r) => Number(r.criteria)),
  noExtras: mean((r) => Number(r.noExtras)),
  score: mean((r) => r.score),
  cost,
};
const average = (part: CaseResult[]) =>
  Math.round((part.reduce((sum, r) => sum + r.score, 0) / part.length) * 100) / 100;
/** Score for every value of every dimension of the coverage matrix. */
const coverage = (["language", "codeLanguage", "task", "ambiguity", "user", "shape"] as const).flatMap(
  (dimension) =>
    [...new Set(cases.map((c) => c[dimension]))].flatMap((value) => {
      const part = valid.filter((r) => cases.find((c) => c.id === r.id)![dimension] === value);
      return part.length ? [{ dimension, value, runs: part.length, score: average(part) }] : [];
    }),
);
console.log(summary);
console.table(coverage);
writeFileSync(out, JSON.stringify({ summary, coverage, instructions, results }, null, 2));
