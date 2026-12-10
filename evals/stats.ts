import { INSTRUCTIONS } from "../src/application/agent/system-prompt.ts";
import { CASES } from "./dataset/cases.ts";

// Read by optimize.py.
if (process.argv.includes("--json")) {
  const cases = CASES.map(({ id, group, split, request, answer, followup }) => ({
    id,
    group,
    split,
    request,
    answer,
    followup,
  }));
  process.stdout.write(JSON.stringify({ instructions: INSTRUCTIONS, cases }), () => process.exit(0));
  await new Promise(() => {});
}

const rows = (["language", "codeLanguage", "task", "ambiguity", "user", "shape"] as const).flatMap(
  (dimension) =>
    [...new Set(CASES.map((c) => c[dimension]))].map((value) => {
      const part = CASES.filter((c) => c[dimension] === value);
      return {
        dimension,
        value,
        cases: part.length,
        problems: new Set(part.map((c) => c.group)).size,
        validation: part.filter((c) => c.split === "validation").length,
      };
    }),
);
console.table(rows);
console.log({
  cases: CASES.length,
  problems: new Set(CASES.map((c) => c.group)).size,
  validation: CASES.filter((c) => c.split === "validation").length,
});
