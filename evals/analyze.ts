// npm run eval:analyze -- <run.jsonl> [other.jsonl] [--sample 30]
// Reads saved runs, no model involved: where it fails, cost per kind of case, differences between two runs,
// and a sample of judge decisions to label by hand (written next to the first run as `<name>.judge-sample.md`).
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CASES } from "./dataset/cases.ts";
import type { CaseResult } from "./lib/runner.ts";

const { values, positionals } = parseArgs({
  options: { sample: { type: "string", default: "30" } },
  allowPositionals: true,
});
const [first, second] = positionals;
if (!first) throw new Error("Usage: npm run eval:analyze -- <run.jsonl> [other.jsonl] [--sample 30]");

const load = (path: string): CaseResult[] =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const byId = new Map(CASES.map((c) => [c.id, c]));
const pct = (n: number, total: number) => (total ? `${Math.round((100 * n) / total)}%` : "-");
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const runs = load(first);
console.log(`\n${first}: ${runs.length} runs, $${runs.reduce((s, r) => s + r.cost, 0).toFixed(2)}`);

console.log("\nMetrics by kind of case (pass rate, mean cost in USD):");
const dimensions = ["task", "ambiguity", "user", "shape", "codeLanguage", "language"] as const;
console.table(
  dimensions.flatMap((dimension) =>
    [...new Set(runs.map((r) => byId.get(r.id)?.[dimension]))].flatMap((value) => {
      const part = runs.filter((r) => byId.get(r.id)?.[dimension] === value);
      if (part.length === 0) return [];
      return [
        {
          dimension,
          value,
          runs: part.length,
          doubts: pct(part.filter((r) => r.doubts).length, part.length),
          criteria: pct(part.filter((r) => r.criteria).length, part.length),
          noExtras: pct(part.filter((r) => r.noExtras).length, part.length),
          cost: Number(mean(part.map((r) => r.cost)).toFixed(4)),
        },
      ];
    }),
  ),
);

/** A problem and its translations count as one sample. */
const groups = new Map<string, CaseResult[]>();
for (const r of runs) {
  const group = byId.get(r.id)?.group ?? r.id;
  groups.set(group, [...(groups.get(group) ?? []), r]);
}
const problems = [...groups].map(([group, part]) => ({
  group,
  runs: part.length,
  score: Number(mean(part.map((r) => r.score)).toFixed(2)),
  failed: ["doubts", "criteria", "noExtras"].filter((m) => part.some((r) => !r[m as "doubts"])).join("+"),
}));
console.log(`\nIndependent problems: ${problems.length} (from ${runs.length} runs).`);
console.log("Hardest problems (lowest mean score):");
console.table(problems.sort((a, b) => a.score - b.score).slice(0, 12));
console.log(
  "Always failing criteria:",
  [...groups]
    .filter(([, p]) => p.every((r) => !r.criteria))
    .map(([g]) => g)
    .join(", ") || "none",
);

// Same problem in several languages should behave alike; a split points at a fragile prompt or case.
const inconsistent = [...groups].filter(
  ([, p]) => p.length > 1 && new Set(p.map((r) => r.criteria)).size > 1,
);
console.log(`Problems whose translations disagree on criteria: ${inconsistent.length}`);
console.log(inconsistent.map(([g]) => g).join(", "));

if (second) {
  const other = new Map(load(second).map((r) => [r.id, r]));
  const shared = runs.filter((r) => other.has(r.id));
  const diff = (a: CaseResult, b: CaseResult) => b.score - a.score;
  const worse = shared.filter((r) => diff(r, other.get(r.id)!) < 0);
  const better = shared.filter((r) => diff(r, other.get(r.id)!) > 0);
  console.log(`\nCompared with ${second} on ${shared.length} shared cases:`);
  console.log(
    `  mean score ${mean(shared.map((r) => r.score)).toFixed(3)} -> ${mean(shared.map((r) => other.get(r.id)!.score)).toFixed(3)}`,
  );
  console.log(`  better: ${better.length}, worse: ${worse.length}`);
  console.log(`  worse: ${worse.map((r) => r.id).join(", ")}`);
  // One run per case: a difference this small could be luck.
  console.log("  Single runs: treat differences of a few cases as noise.");
}

// Judge calibration: ambiguous, non-assumable cases are the ones decided by a model.
const judged = runs.filter((r) => {
  const item = byId.get(r.id);
  return item?.answer !== undefined && !item.assumable && !item.mayAsk;
});
const n = Math.min(Number(values.sample), judged.length);
const step = judged.length / n;
const picked = Array.from({ length: n }, (_, i) => judged[Math.floor(i * step)]!);
const sampleFile = first.replace(/\.jsonl?$/, "") + ".judge-sample.md";
writeFileSync(
  sampleFile,
  [
    "# Judge sample",
    "",
    "For each case write `mine: YES` or `mine: NO`: is at least one recorded question about what the user later clarified?",
    "Count how many agree with the judge: that is its reliability.",
    "",
    ...picked.flatMap((r, i) => {
      const item = byId.get(r.id)!;
      return [
        `## ${i + 1}. ${r.id}`,
        `- Request: ${item.request}`,
        `- Clarification: ${item.answer}`,
        `- Recorded questions: ${r.questions.length ? r.questions.map((q) => `\n  - ${q}`).join("") : "none"}`,
        `- Judge: **${r.doubts ? "YES" : "NO"}**`,
        "- mine:",
        "",
      ];
    }),
  ].join("\n"),
);
console.log(
  `\nJudge: said YES on ${pct(judged.filter((r) => r.doubts).length, judged.length)} of ${judged.length} judged cases.`,
);
console.log(`Sample of ${n} written to ${sampleFile}`);
