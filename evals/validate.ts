// npm run eval:validate [-- --fast]
// Checks the dataset without any model: the original code must fail `required` and pass `preserved`,
// and the reference solution must pass both (and the tests it adds must catch the mutant).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CASES, type LabeledCase } from "./dataset/cases.ts";
import { check, createProject, testsCatch } from "./lib/runner.ts";

const structural: string[] = [];
const seen = new Set<string>();
const splits = new Map<string, Set<string>>();
for (const item of CASES) {
  if (seen.has(item.id)) structural.push(`${item.id}: duplicated id`);
  seen.add(item.id);
  splits.set(item.group, (splits.get(item.group) ?? new Set()).add(item.split));
  if (item.answer && !item.doubt && item.codeLanguage === "js" && item.language === "es")
    structural.push(`${item.id}: has an answer but no doubt pattern`);
  if (item.required.length === 0 && !item.deliverable && !item.mutant)
    structural.push(`${item.id}: nothing is required`);
}
for (const [group, parts] of splits)
  if (parts.size > 1) structural.push(`${group}: versions are spread over train and validation`);

/** Translations share code and checks, so they only need to run once per group, code language and split. */
const representatives = [
  ...new Map(
    CASES.map((c) => [`${c.group}|${c.codeLanguage}|${c.language === "mixed" ? "m" : "x"}`, c]),
  ).values(),
];

async function validate(item: LabeledCase): Promise<string[]> {
  const problems: string[] = [];
  const language = item.codeLanguage;
  const root = createProject(item.code, item.files, language);
  try {
    if (item.required.length > 0 && (await check(root, item.required, language)) && !item.deliverable)
      problems.push("original code already meets `required`: the case measures nothing");
    if (!(await check(root, item.preserved, language)))
      problems.push("original code fails `preserved`: the check is wrong");
    const files = { [`src/index.${language}`]: item.solution, ...item.solutionFiles };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), `${content}\n`);
    }
    if (!(await check(root, item.required, language))) problems.push("solution fails `required`");
    if (!(await check(root, item.preserved, language))) problems.push("solution fails `preserved`");
    if (item.mutant && !(await testsCatch(root, item.mutant, language)))
      problems.push("tests of the solution do not pass, or do not catch the mutant");
  } catch (e) {
    problems.push(`could not run: ${(e as Error).message}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return problems;
}

const failures: string[] = [];
let done = 0;
const queue = [...representatives];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      for (const problem of await validate(item)) failures.push(`${item.id}: ${problem}`);
      done++;
    }
  }),
);

for (const line of [...structural, ...failures]) console.log(`✘ ${line}`);
console.log(
  `${CASES.length} cases (${representatives.length} run, ${done} done): ${structural.length} structural problems, ${failures.length} failed checks.`,
);
process.exit(structural.length + failures.length ? 1 : 0);
