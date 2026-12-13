import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createModels } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { CASES } from "../evals/dataset/cases.ts";
import { check, createProject, judgeDoubt, runCase, score, testsCatch } from "../evals/lib/runner.ts";
import { piProvider } from "../src/adapters/out/models/pi-ai.ts";
import { hasSandbox } from "../src/adapters/out/sandbox/sandbox-profile.ts";

test("the dataset covers the matrix without leaking versions between splits", () => {
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  const splitOf = new Map<string, string>();
  for (const item of CASES) {
    assert.equal(splitOf.get(item.group) ?? item.split, item.split, `${item.group} is in both splits`);
    splitOf.set(item.group, item.split);
  }
  for (const dimension of ["language", "codeLanguage", "task", "ambiguity", "user", "shape"] as const) {
    for (const value of new Set(CASES.map((c) => c[dimension]))) {
      const part = CASES.filter((c) => c[dimension] === value);
      assert.ok(part.length >= 20, `${dimension}=${value}: only ${part.length}`);
      for (const split of ["train", "validation"])
        assert.ok(
          part.some((c) => c.split === split),
          `${dimension}=${value} missing in ${split}`,
        );
    }
  }
});

test("every case separates the original code from a correct solution", { skip: !hasSandbox() }, async () => {
  const failures: string[] = [];
  // Translations share their code and checks, so each problem is verified once per code language.
  const unique = new Map(CASES.map((c) => [`${c.group}.${c.codeLanguage}`, c]));
  for (const item of unique.values()) {
    const language = item.codeLanguage;
    const original = createProject(item.code, item.files, language);
    const solved = createProject(item.solution, { ...item.files, ...item.solutionFiles }, language);
    const expect = (ok: boolean, problem: string) => ok || failures.push(`${item.id}: ${problem}`);
    // Investigations are judged by the written conclusion, which has no code to run.
    if (!item.deliverable) {
      const done =
        (await check(original, item.required, language)) &&
        (!item.mutant || (await testsCatch(original, item.mutant, language)));
      expect(!done, "doing nothing passes");
    }
    expect(await check(original, item.preserved, language), "preserved is not original behavior");
    expect(await check(solved, [...item.required, ...item.preserved], language), "solution fails");
    if (item.mutant)
      expect(await testsCatch(solved, item.mutant, language), "solution tests miss the mutant");
    for (const path of item.unchanged ?? [])
      expect(
        readFileSync(join(solved, path), "utf8") === readFileSync(join(original, path), "utf8"),
        `${path} changes`,
      );
    rmSync(original, { recursive: true });
    rmSync(solved, { recursive: true });
  }
  assert.deepEqual(failures, []);
});

test("the judge decides whether the ambiguity was asked", async () => {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const judge = piProvider(models, faux.getModel());
  faux.setResponses([fauxAssistantMessage("YES"), fauxAssistantMessage("NO")]);
  assert.equal((await judgeDoubt(judge, CASES[0]!, ["q"])).ok, true);
  assert.equal((await judgeDoubt(judge, CASES[0]!, ["q"])).ok, false);
  assert.equal((await judgeDoubt(judge, CASES[0]!, [])).ok, false);
});

test("doing nothing scores low", () => {
  assert.equal(score(true, false, true), 0.1);
  assert.equal(score(true, true, true), 1);
});

test("a scripted conversation is played and measured end to end", { skip: !hasSandbox() }, async () => {
  const item = CASES.find((c) => c.id === "greet-empty")!;
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const call = (name: string, args: Record<string, string | number>) =>
    fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" });
  const update = (section: string, content: string) => call("update_task", { section, content });
  faux.setResponses([
    call("create_task", { title: "Greeting", type: "feature" }),
    call("request_transition", { to: "definition" }),
    call("ask_question", { question: "¿Los espacios cuentan como vacío?" }),
    fauxAssistantMessage("¿Los espacios cuentan?"),
    call("answer_question", { number: 1, answer: "No" }),
    update("Problem", "Empty name."),
    update("Expected outcome", "Friend."),
    update("Scope", "greet."),
    update("Acceptance criteria", "- [ ] Empty uses amigo."),
    update("Files", "- src/index.js"),
    update("Verification plan", "Manual."),
    fauxAssistantMessage("Lista para aprobar."),
    call("request_transition", { to: "in_progress" }),
    call("edit_file", { path: "src/index.js", old_text: item.code, new_text: item.solution }),
    call("git_commit", { message: "Greeting" }),
    call("request_transition", { to: "verify" }),
    fauxAssistantMessage("Hecho."),
  ]);
  const result = await runCase(item, piProvider(models, faux.getModel()));
  assert.deepEqual([result.status, result.score, result.error], ["verify", 1, undefined]);
});
