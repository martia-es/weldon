import { ASSUMABLE } from "./assumable.ts";
import { BASE_CASES } from "./cases-base.ts";
import { EXTRA_CASES } from "./cases-extra.ts";
import { VARIETY_CASES } from "./cases-variety.ts";
import { ENGLISH } from "./english.ts";
import { SCENARIOS, type Ambiguity, type Shape, type Task, type UserBehavior } from "./scenarios.ts";

/**
 * Each case is a small project and a request.
 * - `doubt` marks an ambiguous request: a recorded question must match it, and `answer` is the user's reply.
 * - `required` checks the requested behavior (the original code fails them).
 * - `preserved` checks behavior nobody asked to change (the original code passes them).
 * Checks are JavaScript expressions, or promises, with the exports of every module in src/ in scope,
 * plus `MODULES`, the file names in src/.
 */
export interface EvalCase {
  id: string;
  split: "train" | "validation";
  /** Defaults to "single-function". */
  category?: string;
  /** Content of src/index.js. */
  code: string;
  /** Other project files. */
  files?: Record<string, string>;
  /** A message the user sends before approving that changes the request. */
  followup?: string;
  /** Asking is neither required nor penalized. */
  mayAsk?: boolean;
  request: string;
  doubt?: RegExp;
  answer?: string;
  solution: string;
  solutionFiles?: Record<string, string>;
  required: string[];
  preserved: string[];
  /** Files that must stay byte for byte as they were. */
  unchanged?: string[];
  /** Investigations: the written conclusion must match. */
  deliverable?: RegExp;
  /** Broken version of the code that newly written tests must catch. */
  mutant?: string;
}

/** A case with every dimension of the coverage matrix filled in. */
export interface LabeledCase extends EvalCase {
  /** Versions of the same problem share a group, and therefore a split. */
  group: string;
  language: "es" | "en" | "mixed";
  codeLanguage: "js" | "ts" | "py";
  /** "change" marks the first JavaScript cases, not classified as feature or bug. */
  task: Task | "change";
  ambiguity: Ambiguity;
  user: UserBehavior;
  shape: Shape;
  /** Assuming and writing it down is as good as asking. */
  assumable?: boolean;
}

const javascript: LabeledCase[] = [...BASE_CASES, ...EXTRA_CASES, ...VARIETY_CASES].flatMap((item) => {
  const labeled: LabeledCase = {
    ...item,
    group: item.id,
    language: item.id === "ny-english" ? "en" : "es",
    codeLanguage: "js",
    task: item.category === "refactor" ? "refactor" : "change",
    ambiguity: item.id === "ny-contradiction" ? "contradiction" : item.doubt ? "one" : "none",
    user: item.followup ? "changes-mind" : "answers",
    shape: item.category === "multi-file" ? "multi" : "single",
  };
  const [request, answer, followup] = ENGLISH[item.id]!;
  // "ny-english" is already in English, so its translation is the Spanish one.
  const language = labeled.language === "en" ? "es" : "en";
  return [labeled, { ...labeled, id: `${item.id}.${language}`, language, request, answer, followup }];
});

/** Held-out scenarios, chosen so that every value of the matrix appears in both splits. */
const VALIDATION = new Set([
  "f-max-items", "f-weather", "f-archived", "b-injected-delete", "b-rate", "r-rename",
  "t-adult", "i-timeout", "i-wrong-total", "c-spaces", "x-missing-function", "x-pagination",
]);

const generated: LabeledCase[] = SCENARIOS.flatMap((scenario, index) => {
  const [task, ambiguity, user, shape] = scenario.tags;
  const split = VALIDATION.has(scenario.id) ? ("validation" as const) : ("train" as const);
  const variants: ["es" | "en" | "mixed", "ts" | "py"][] = [["es", "ts"], ["en", "ts"], ["es", "py"], ["en", "py"], ["mixed", index % 2 ? "py" : "ts"]];
  return variants.map(([language, codeLanguage]) => {
    const source = scenario[codeLanguage];
    const text = language === "en" ? 1 : 0;
    return {
      ...source,
      id: `${scenario.id}.${codeLanguage}.${language}`,
      group: scenario.id,
      category: task,
      split,
      language,
      codeLanguage,
      task,
      ambiguity,
      user,
      shape,
      request: scenario.request[language === "mixed" ? 2 : text],
      answer: scenario.answer?.[text],
      followup: scenario.followup?.[text],
      mayAsk: ambiguity === "none" && user === "changes-mind",
      required: scenario.required,
      preserved: scenario.preserved,
      unchanged: scenario.unchanged?.map((path) => `${path}.${codeLanguage}`),
      deliverable: scenario.deliverable,
    };
  });
});

export const CASES: LabeledCase[] = [...javascript, ...generated].map((item) => ({ ...item, assumable: ASSUMABLE.has(item.group) }));

/** A case expects a question when the user has something to clarify. */
export const isAmbiguous = (item: EvalCase) => item.answer !== undefined;
