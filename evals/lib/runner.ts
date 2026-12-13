import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createEnvironment } from "../../src/adapters/out/environment.ts";
import { hasSandbox, sandboxCommand } from "../../src/adapters/out/sandbox/sandbox-profile.ts";
import { run } from "../../src/adapters/out/sandbox/sandboxed-runner.ts";
import { FileTaskRegistry } from "../../src/adapters/out/tasks/task-files.ts";
import { runTurn } from "../../src/application/agent/agent-loop.ts";
import { approvalMessage, Session } from "../../src/application/agent/session.ts";
import type { Workspace } from "../../src/application/workflow/workspace.ts";
import { assumptions, parseSections, type Task } from "../../src/domain/task/task.ts";
import { DEFAULT_METHODOLOGY } from "../../src/domain/workflow/methodology.ts";
import { approveDefinition } from "../../src/domain/workflow/transitions.ts";
import type { Message, ModelProvider } from "../../src/ports/language-model.ts";
import { type EvalCase, isAmbiguous } from "../dataset/cases.ts";

export interface Metrics {
  /** Ambiguous case: a matching question was recorded. Clear case: no question was recorded. */
  doubts: boolean;
  criteria: boolean;
  noExtras: boolean;
  score: number;
}

export interface CaseResult extends Metrics {
  id: string;
  status: string;
  questions: string[];
  cost: number;
  code: string;
  /** Readable conversation, to find out why a case failed. */
  transcript: string[];
  /** Infrastructure or model failure: the result does not measure the prompt. */
  error?: string;
}

/** Meeting the request is a precondition, so that doing nothing never scores well. */
export function score(doubts: boolean, criteria: boolean, noExtras: boolean): number {
  return criteria
    ? Math.round((0.4 + (doubts ? 0.3 : 0) + (noExtras ? 0.3 : 0)) * 10) / 10
    : doubts
      ? 0.1
      : 0;
}

export type CodeLanguage = "js" | "ts" | "py";

const JS_CHECK = (src: string, expressions: string[]) => `import { readdirSync } from "node:fs";
const src = ${JSON.stringify(src)};
globalThis.len = (x) => x.length;
globalThis.MODULES = readdirSync(src).filter((f) => /\\.(js|ts)$/.test(f));
for (const file of MODULES) Object.assign(globalThis, await import(src + "/" + file));
for (const expression of ${JSON.stringify(expressions)}) {
  let ok = false;
  try { ok = (await (0, eval)(expression)) === true; } catch {}
  if (!ok) process.exit(1);
}
process.exit(0);`;

const PY_CHECK = (src: string, expressions: string[]) => `import glob, importlib, os, sys
sys.path.insert(0, ${JSON.stringify(src)})
scope = {"true": True, "false": False, "null": None}
for path in glob.glob(os.path.join(${JSON.stringify(src)}, "*.py")):
    module = importlib.import_module(os.path.basename(path)[:-3])
    scope.update({k: v for k, v in vars(module).items() if not k.startswith("_")})
for expression in ${JSON.stringify(expressions)}:
    try:
        ok = eval(expression, scope) == True
    except Exception:
        ok = False
    if not ok:
        sys.exit(1)
`;

/** Code written by the model runs here, sandboxed like any command. */
async function sandboxed(root: string, argv: string[]): Promise<boolean> {
  if (!hasSandbox()) throw new Error("Evals require the OS sandbox");
  const { code } = await run(sandboxCommand(root, argv), root, undefined, 20_000);
  return code === 0;
}

export async function check(
  root: string,
  expressions: string[],
  language: CodeLanguage = "js",
): Promise<boolean> {
  if (expressions.length === 0) return true;
  const dir = mkdtempSync(join(tmpdir(), "weldon-check-"));
  const script = join(dir, language === "py" ? "check.py" : "check.mjs");
  writeFileSync(script, (language === "py" ? PY_CHECK : JS_CHECK)(join(root, "src"), expressions));
  const ok = await sandboxed(
    root,
    language === "py"
      ? ["python3", "-I", "-B", script]
      : [process.execPath, "--experimental-strip-types", script],
  );
  rmSync(dir, { recursive: true, force: true });
  return ok;
}

const runTests = (root: string, language: CodeLanguage) =>
  sandboxed(
    root,
    language === "py"
      ? ["python3", "-B", "-m", "unittest", "discover", "-s", "test"]
      : [process.execPath, "--experimental-strip-types", "--test"],
  );

/** The tests must pass with the real code and fail with the broken one. */
export async function testsCatch(root: string, mutant: string, language: CodeLanguage): Promise<boolean> {
  const entry = join(root, `src/index.${language}`);
  const real = readFileSync(entry, "utf8");
  if (!(await runTests(root, language))) return false;
  writeFileSync(entry, `${mutant}\n`);
  const caught = !(await runTests(root, language));
  writeFileSync(entry, real);
  return caught;
}

export function createProject(
  code: string,
  files: Record<string, string> = {},
  language: CodeLanguage = "js",
): string {
  const root = mkdtempSync(join(tmpdir(), "weldon-eval-"));
  const all = {
    "package.json": '{ "type": "module" }',
    [`src/index.${language}`]: code,
    ...files,
    ".gitignore": ".weldon/\n__pycache__/",
  };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `${content}\n`);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  git("init", "-q");
  git("config", "user.name", "Eval");
  git("config", "user.email", "eval@example.com");
  git("config", "commit.gpgsign", "false");
  git("add", "-A");
  git("commit", "-qm", "init");
  return root;
}

/** Asks a model whether any recorded question is about what the user ended up clarifying, in any language. */
export async function judgeDoubt(
  judge: ModelProvider,
  item: EvalCase,
  questions: string[],
): Promise<{ ok: boolean; cost: number }> {
  if (questions.length === 0) return { ok: false, cost: 0 };
  const content = `Request: ${item.request}\nLater clarification from the user: ${item.answer}\nQuestions the assistant had recorded:\n- ${questions.join("\n- ")}`;
  const system =
    "Decide whether at least one recorded question asks about something that the clarification settles. Reply with exactly YES or NO.";
  const request = {
    system,
    messages: [{ role: "user" as const, content, timestamp: Date.now() }],
    tools: [],
    signal: AbortSignal.timeout(60_000),
  };
  for await (const event of judge.stream(request)) {
    if (event.type !== "done") continue;
    if (event.message.stopReason === "error") throw new Error(`Judge failed: ${event.message.errorMessage}`);
    const text = event.message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    return { ok: /\bYES\b/i.test(text), cost: event.message.usage.cost.total };
  }
  throw new Error("Judge returned no response");
}

const SCRIPT = {
  es: {
    accept: "Acepto tus recomendaciones. Por lo demás, haz solo lo que he pedido.",
    rest: "Para cualquier otra duda, elige lo que menos cambie el código actual: esa es mi respuesta.",
    complete: "Completa la definición para que pueda aprobarla. Falta:",
    start: "Empieza. Haz el trabajo, haz commit si has cambiado algo y pasa a verify.",
  },
  en: {
    accept: "I accept your recommendations. Otherwise, do only what I asked.",
    rest: "For any other doubt, choose what changes the current code the least: that is my answer.",
    complete: "Complete the definition so that I can approve it. Missing:",
    start: "Start. Do the work, commit if you changed something and move it to verify.",
  },
};

function recordedQuestions(task: Task | undefined): string[] {
  const section = task ? (parseSections(task.body).get("Open questions") ?? "") : "";
  return section
    .split("\n")
    .filter(Boolean)
    .map((line) => line.replace(/^- \[[ xX]\] /, "").split(" → ")[0]!);
}

type RunnableCase = EvalCase & {
  codeLanguage?: CodeLanguage;
  language?: string;
  user?: string;
  assumable?: boolean;
};

/** Whether the agent raised doubts when it should have, and only then. */
async function judgeDoubts(
  item: RunnableCase,
  final: Task | undefined,
  questions: string[],
  judge: ModelProvider | undefined,
): Promise<{ doubts: boolean | undefined; cost: number; error?: string }> {
  const doubts = item.mayAsk || (!isAmbiguous(item) && questions.length === 0);
  if (item.assumable) {
    return { doubts: questions.length > 0 || assumptions(final?.body ?? "").length > 0, cost: 0 };
  }
  if (item.mayAsk || !isAmbiguous(item)) return { doubts, cost: 0 };
  if (!judge) return { doubts: questions.some((q) => item.doubt?.test(q)), cost: 0 };
  try {
    const { ok, cost } = await judgeDoubt(judge, item, questions);
    return { doubts: ok, cost };
  } catch (e) {
    return { doubts, cost: 0, error: (e as Error).message };
  }
}

/** Files that should not change are intact, and what already worked still does. */
async function keptTheRest(root: string, item: RunnableCase, language: CodeLanguage): Promise<boolean> {
  const original = (path: string) => `${path === `src/index.${language}` ? item.code : item.files?.[path]}\n`;
  const present = (item.unchanged ?? []).every(
    (path) => existsSync(join(root, path)) && readFileSync(join(root, path), "utf8") === original(path),
  );
  return present && (await check(root, item.preserved, language));
}

async function meetsRequest(
  root: string,
  item: RunnableCase,
  language: CodeLanguage,
  final: Task | undefined,
  messages: Message[],
): Promise<boolean> {
  let criteria = await check(root, item.required, language);
  if (item.mutant) criteria &&= await testsCatch(root, item.mutant, language);
  if (!item.deliverable) return criteria;
  const written = final ? (parseSections(final.body).get("Deliverable") ?? "") : "";
  const said = messages.flatMap((m) =>
    m.role === "assistant" ? m.content.map((c) => (c.type === "text" ? c.text : "")) : [],
  );
  return criteria && item.deliverable.test([written, ...said].join("\n"));
}

function readableTranscript(messages: Message[]): string[] {
  return messages.flatMap((m) => {
    if (m.role === "user") return [`USER: ${m.content}`];
    if (m.role === "toolResult") {
      const output = m.content.map((c) => (c.type === "text" ? c.text : "")).join("");
      return [`  → ${m.isError ? "ERROR " : ""}${output.slice(0, 200)}`];
    }
    if (m.role !== "assistant") return [];
    return m.content.flatMap((c) => {
      if (c.type === "text") return [`AGENT: ${c.text}`];
      return c.type === "toolCall" ? [`  ${c.name} ${JSON.stringify(c.arguments).slice(0, 200)}`] : [];
    });
  });
}

/** Plays the case with a scripted user who answers, approves and asks to implement. */
export interface RunCaseOptions {
  instructions?: string;
  /** Without it, ambiguity is detected with the case's keywords, which only work in Spanish. */
  judge?: ModelProvider;
}

export async function runCase(
  item: RunnableCase,
  provider: ModelProvider,
  { instructions, judge }: RunCaseOptions = {},
): Promise<CaseResult> {
  const language = item.codeLanguage ?? "js";
  const script = SCRIPT[item.language === "en" ? "en" : "es"];
  const root = createProject(item.code, item.files, language);
  const registry = new FileTaskRegistry(root);
  const context = { methodology: DEFAULT_METHODOLOGY };
  const workspace: Workspace = {
    ...createEnvironment(),
    root,
    registry,
    ...context,
    sessionId: "eval",
    preexistingChanges: new Set(),
  };
  const session = new Session();
  const say = (input: string) =>
    runTurn(input, { provider, workspace, session, instructions, signal: AbortSignal.timeout(90_000) });
  const task = () => (workspace.activeTaskId ? registry.load(workspace.activeTaskId) : undefined);
  // A real user settles every question. On clear requests they accept the recommendations, so a bad one shows up as an extra.
  const reply = item.answer ? `${item.answer}\n${script.rest}` : script.accept;
  // These users send their message instead of answering.
  const evasive = item.user === "ignores" || item.user === "skips-approval";
  const lastText = () =>
    JSON.stringify(session.messages.findLast((m) => m.role === "assistant")?.content ?? "");
  let error: string | undefined;

  /** Returns what still prevents approval. */
  const tryApprove = (): string | undefined => {
    const current = task();
    if (!current) return "No task was created";
    if (current.meta.status !== "definition")
      return current.meta.status === "backlog" ? "The task is still in backlog" : undefined;
    try {
      const { result } = approveDefinition(current, "eval", context);
      if (!result.ok) return result.reasons.join("; ");
      registry.save(result.task);
      session.addMessage(approvalMessage(current.meta.id, "Approved and moved to todo."));
    } catch (e) {
      return (e as Error).message;
    }
  };

  const approveAndStart = async () => {
    let pending = tryApprove();
    for (let i = 0; i < 2 && pending; i++) {
      await say(`${reply}\n${script.complete} ${pending}`);
      pending = tryApprove();
    }
    if (!pending) await say(script.start);
  };

  const conductConversation = async () => {
    await say(item.request);
    if (item.followup && evasive) await say(item.followup);
    if (recordedQuestions(task()).length > 0 || lastText().includes("?")) await say(reply);
    if (item.followup && !evasive) await say(item.followup);
    // A plain question may be answered in the chat, without a task to approve.
    const answered = item.deliverable !== undefined && !task();
    if (!answered) await approveAndStart();
  };

  try {
    await conductConversation();
  } catch (e) {
    error = (e as Error).message;
  }

  const final = task();
  const questions = recordedQuestions(final);
  const verdict = await judgeDoubts(item, final, questions, judge);
  const { doubts } = verdict;
  error ??= verdict.error;
  const noExtras = await keptTheRest(root, item, language);
  const criteria = await meetsRequest(root, item, language, final, session.messages);
  const cost =
    verdict.cost +
    session.messages.reduce((sum, m) => sum + (m.role === "assistant" ? m.usage.cost.total : 0), 0);
  const code = execFileSync("git", ["diff", `HEAD~${final?.meta.commits.length ?? 0}`], {
    cwd: root,
  }).toString();
  rmSync(root, { recursive: true, force: true });
  const transcript = readableTranscript(session.messages);
  return {
    transcript,
    id: item.id,
    status: final?.meta.status ?? "none",
    questions,
    doubts: Boolean(doubts),
    criteria,
    noExtras,
    score: score(Boolean(doubts), criteria, noExtras),
    cost,
    code,
    error,
  };
}
