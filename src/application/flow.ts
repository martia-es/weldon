// Offers the next decision as soon as a task is ready for it, and carries it out.
// The decisions are the human's: nothing here is reachable by the model.
import { allowedFiles, assumptions, criteria, openQuestions, recordAnswer, sections, suggestedAnswers, type Status, type Task } from "../core/task/task.ts";
import { approveDefinition, transition } from "../core/workflow/transitions.ts";
import { acceptResult, rejectResult, taskDiff, type CheckResult } from "./verify.ts";
import { activeTask, type Workspace } from "../core/workspace.ts";
import type { Methodology } from "../core/workflow/methodology.ts";
import type { Isolation } from "../core/ports.ts";

export interface Option<T> {
  value: T;
  label: string;
  hint?: string;
}

/** Port: how the human is shown things and asked to decide. */
export interface FlowUI {
  print(text: string): void;
  /** Breaks long lines to fit where they are shown. */
  wrap(text: string): string;
  /** Undefined when the user dismisses the menu. */
  choose<T>(question: string, options: Option<T>[]): Promise<T | undefined>;
  input(question: string): Promise<string | undefined>;
}

export interface FlowDeps {
  workspace: Workspace;
  ui: FlowUI;
  by: string;
  /** Sends a message to the agent. False when the user stopped the reply. */
  turn(message: string): Promise<boolean>;
  checks(id: string): Promise<CheckResult[]>;
  /** Present when tasks are built in their own worktree. */
  trees?: Isolation;
}

export function readyToApprove(task: Task, methodology: Methodology): boolean {
  // A dry run: nothing is saved.
  return openQuestions(task.body).length === 0 && approveDefinition(task, "preview", { methodology }).result.ok;
}

function definition(task: Task, wrap: FlowUI["wrap"]): string {
  const parts = [...sections(task.body)].filter(([title, content]) => content && title !== "History");
  return parts.map(([title, content]) => `\n${title}\n${wrap(content)}`).join("\n");
}

/** What the user needs to decide; the rest is one menu option away. */
function summary(task: Task, wrap: FlowUI["wrap"]): string {
  const list = (items: string[]) => wrap(items.map((item) => `• ${item}`).join("\n"));
  const assumed = assumptions(task.body);
  return [
    `\n${task.meta.id}  ${task.meta.title}`,
    `\nDone when\n${list(criteria(task.body).map((c) => c.text))}`,
    ...(allowedFiles(task.body).length ? [`\nFiles it may change\n${list(allowedFiles(task.body))}`] : []),
    ...(assumed.length ? [`\n⚠ Assumed without asking you\n${list(assumed)}`] : []),
  ].join("\n");
}

async function build({ workspace, turn, trees, ui }: FlowDeps, id: string): Promise<boolean> {
  // Before moving the task, so a failure leaves it ready to retry.
  if (trees) ui.print(await trees.isolate(id));
  const started = transition(workspace.registry.load(id), "in_progress", { methodology: workspace.methodology });
  if (!started.ok) throw new Error(started.reasons.join("; "));
  workspace.registry.save(started.task);
  return turn(`[Weldon] The user approved ${id} and it is in_progress. Implement it now, run the tests, commit and request verify.`);
}

/** One menu per open question. Answers are saved as they are given. */
async function answerQuestions({ workspace, ui, turn }: FlowDeps, id: string): Promise<boolean> {
  const answers: string[] = [];
  for (const question of openQuestions(workspace.registry.load(id).body)) {
    const suggested = suggestedAnswers(workspace.registry.load(id).body, question);
    let answer: string | undefined;
    if (suggested.length > 0) {
      // Numbers, so no suggested text can collide with "something else".
      const choice = await ui.choose(question, [
        ...suggested.map((label, i) => ({ value: i, label, hint: i === 0 ? "recommended" : undefined })),
        { value: -1, label: "Something else…" },
      ]);
      if (choice === undefined) return false;
      answer = suggested[choice] ?? (await ui.input(question));
    } else answer = await ui.input(question);
    if (!answer?.trim()) return false;
    const task = workspace.registry.load(id);
    workspace.registry.save({ ...task, body: recordAnswer(task.body, question, answer) });
    answers.push(`- ${question} → ${answer}`);
  }
  return turn(`[Weldon] The user answered, and the answers are recorded:\n${answers.join("\n")}\nComplete the definition.`);
}

/** One decision of the human. True when the agent worked afterwards, so there may be another. */
type Decision = (deps: FlowDeps, task: Task) => Promise<boolean>;

async function approveOrChange(deps: FlowDeps, task: Task): Promise<boolean> {
  const { workspace, ui, by } = deps;
  const { id } = task.meta;
  if (openQuestions(task.body).length > 0) return answerQuestions(deps, id);
  if (!readyToApprove(task, workspace.methodology)) return false;
  ui.print(summary(task, ui.wrap));
  let choice: string | undefined;
  do {
    choice = await ui.choose("The definition is ready. What now?", [
      { value: "build", label: "Approve and build", hint: "the agent starts writing code" },
      { value: "change", label: "Change something", hint: "keep talking" },
      { value: "full", label: "Show the full definition" },
    ]);
    if (choice === "full") ui.print(definition(task, ui.wrap));
  } while (choice === "full");
  if (choice !== "build") return false;
  const { result } = approveDefinition(task, by, { methodology: workspace.methodology });
  if (!result.ok) throw new Error(result.reasons.join("; "));
  workspace.registry.save(result.task);
  return build(deps, id);
}

async function offerBuild(deps: FlowDeps, task: Task): Promise<boolean> {
  const { id } = task.meta;
  const choice = await deps.ui.choose(`${id} is approved. Build it now?`, [
    { value: "build", label: "Build" },
    { value: "later", label: "Not now" },
  ]);
  return choice === "build" && build(deps, id);
}

async function offerFix({ workspace, ui, turn }: FlowDeps, id: string, failed: CheckResult[]): Promise<boolean> {
  const report = failed.map((c) => `${c.check} failed:\n${c.output.slice(-2000)}`).join("\n");
  ui.print(report);
  const choice = await ui.choose("Checks failed. What now?", [
    { value: "fix", label: "Ask the agent to fix it" },
    { value: "later", label: "Decide later" },
  ]);
  if (choice !== "fix") return false;
  rejectResult(workspace, id, `checks failed: ${failed.map((c) => c.check).join(", ")}`);
  return turn(`[Weldon] ${id} is in_progress again.\n${report}\nFix it, commit and request verify.`);
}

function accept({ workspace, ui, by, trees }: FlowDeps, id: string): void {
  const result = acceptResult(workspace, id, by);
  ui.print(result.ok ? `${id} is done.` : `Not done: ${result.reasons.join("; ")}`);
  if (!result.ok) return;
  const delivered = trees?.deliver(id);
  if (delivered) ui.print(delivered);
  // The session is free to work on another task.
  workspace.activeTaskId = undefined;
}

async function acceptOrReject(deps: FlowDeps, id: string): Promise<boolean> {
  const { workspace, ui, trees } = deps;
  if (Object.keys(workspace.methodology.checks).length === 0) {
    ui.print("Warning: no checks are configured, so nothing was executed. Add them with `weldon init`.");
  }
  const current = workspace.registry.load(id);
  ui.print(taskDiff(workspace, current));
  ui.print(`Acceptance criteria:\n${criteria(current.body).map((c) => `  - ${c.text}`).join("\n")}`);
  const choice = await ui.choose("Accepting confirms every criterion above is met.", [
    { value: "accept", label: trees && current.meta.branch ? trees.deliveryLabel : "Accept", hint: "mark the task as done" },
    { value: "reject", label: "Reject", hint: "say what is wrong and the agent fixes it" },
    { value: "later", label: "Decide later" },
  ]);
  if (choice === "accept") accept(deps, id);
  if (choice !== "reject") return false;
  const reason = await ui.input("What is wrong?");
  return reason ? reject(deps, id, reason) : false;
}

async function review(deps: FlowDeps, task: Task): Promise<boolean> {
  const { id } = task.meta;
  deps.ui.print("\nRunning checks...");
  const checks = await deps.checks(id);
  for (const c of checks) deps.ui.print(`${c.passed ? "✔" : "✘"} ${c.check}: ${c.command}`);
  const failed = checks.filter((c) => !c.passed);
  return failed.length > 0 ? offerFix(deps, id, failed) : acceptOrReject(deps, id);
}

/** The states that wait for the human. */
const DECISIONS: Partial<Record<Status, Decision>> = { definition: approveOrChange, todo: offerBuild, verify: review };

/** Returns false when there is nothing to decide, or the user prefers to keep talking. */
async function decide(deps: FlowDeps): Promise<boolean> {
  deps.trees?.sync();
  const task = activeTask(deps.workspace);
  if (!task || task.meta.blocked) return false;
  return (await DECISIONS[task.meta.status]?.(deps, task)) ?? false;
}

export async function reject({ workspace, turn }: FlowDeps, id: string, reason: string): Promise<boolean> {
  rejectResult(workspace, id, reason);
  return turn(`[Weldon] The user rejected the result of ${id}: ${reason}. It is in_progress. Fix it, commit and request verify.`);
}

export async function advance(deps: FlowDeps): Promise<void> {
  while (await decide(deps));
}
