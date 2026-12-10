// What happens after the agent stops: each task state that waits for the human gets a decision, which is carried out.
// The decisions are the human's: nothing here is reachable by the model.
//
//   definition → approveDefinitionOrChange (open questions are answered first)
//   todo       → offerImplementation
//   verify     → reviewResult (checks, then accept or reject)
import {
  allowedFiles,
  assumptions,
  criteria,
  openQuestions,
  parseSections,
  recordAnswer,
  type Status,
  suggestedAnswers,
  type Task,
} from "../../domain/task/task.ts";
import type { Methodology } from "../../domain/workflow/methodology.ts";
import { approveDefinition, transition } from "../../domain/workflow/transitions.ts";
import type { FlowUI } from "../../ports/flow-ui.ts";
import type { Isolation } from "../../ports/machine.ts";
import { acceptResult, type CheckResult, rejectResult, taskDiff } from "../workflow/verify.ts";
import { activeTask, type Workspace } from "../workflow/workspace.ts";

export interface FlowDependencies {
  workspace: Workspace;
  ui: FlowUI;
  userName: string;
  /** Sends a message to the agent. False when the user stopped the reply. */
  sendToAgent(message: string): Promise<boolean>;
  runChecks(id: string): Promise<CheckResult[]>;
  /** Present when tasks are built in their own worktree. */
  isolation?: Isolation;
}

/** One decision of the human. True when the agent worked afterwards, so there may be another. */
type Decision = (dependencies: FlowDependencies, task: Task) => Promise<boolean>;

/** The states that wait for the human. */
const DECISION_BY_STATUS: Partial<Record<Status, Decision>> = {
  definition: approveDefinitionOrChange,
  todo: offerImplementation,
  verify: reviewResult,
};

/** Offers one decision after another, until none is left or the user prefers to keep talking. */
export async function offerNextDecisions(dependencies: FlowDependencies): Promise<void> {
  while (await offerDecision(dependencies));
}

/** False when there is nothing to decide, or the user prefers to keep talking. */
async function offerDecision(dependencies: FlowDependencies): Promise<boolean> {
  dependencies.isolation?.switchToActiveTaskFolder();
  const task = activeTask(dependencies.workspace);
  if (!task || task.meta.blocked) return false;
  return (await DECISION_BY_STATUS[task.meta.status]?.(dependencies, task)) ?? false;
}

// Definition

export function isReadyToApprove(task: Task, methodology: Methodology): boolean {
  // A dry run: nothing is saved.
  return (
    openQuestions(task.body).length === 0 && approveDefinition(task, "preview", { methodology }).result.ok
  );
}

async function approveDefinitionOrChange(dependencies: FlowDependencies, task: Task): Promise<boolean> {
  const { workspace, ui, userName } = dependencies;
  const { id } = task.meta;
  if (openQuestions(task.body).length > 0) return answerOpenQuestions(dependencies, id);
  if (!isReadyToApprove(task, workspace.methodology)) return false;

  ui.print(formatDefinitionSummary(task, ui.wrap));
  let choice: string | undefined;
  do {
    choice = await ui.choose("The definition is ready. What now?", [
      { value: "build", label: "Approve and build", hint: "the agent starts writing code" },
      { value: "change", label: "Change something", hint: "keep talking" },
      { value: "full", label: "Show the full definition" },
    ]);
    if (choice === "full") ui.print(formatDefinition(task, ui.wrap));
  } while (choice === "full");
  if (choice !== "build") return false;

  const { result } = approveDefinition(task, userName, { methodology: workspace.methodology });
  if (!result.ok) throw new Error(result.reasons.join("; "));
  workspace.registry.save(result.task);
  return startImplementation(dependencies, id);
}

/** One menu per open question. Answers are saved as they are given. */
async function answerOpenQuestions(
  { workspace, ui, sendToAgent }: FlowDependencies,
  id: string,
): Promise<boolean> {
  const answers: string[] = [];
  for (const question of openQuestions(workspace.registry.load(id).body)) {
    const answer = await askQuestion(
      ui,
      question,
      suggestedAnswers(workspace.registry.load(id).body, question),
    );
    if (!answer?.trim()) return false;
    const task = workspace.registry.load(id);
    workspace.registry.save({ ...task, body: recordAnswer(task.body, question, answer) });
    answers.push(`- ${question} → ${answer}`);
  }
  return sendToAgent(
    `[Weldon] The user answered, and the answers are recorded:\n${answers.join("\n")}\nComplete the definition.`,
  );
}

/** Undefined when the user dismisses it. */
async function askQuestion(ui: FlowUI, question: string, suggested: string[]): Promise<string | undefined> {
  if (suggested.length === 0) return ui.input(question);
  // Numbers, so no suggested text can collide with "something else".
  const choice = await ui.choose(question, [
    ...suggested.map((label, index) => ({
      value: index,
      label,
      hint: index === 0 ? "recommended" : undefined,
    })),
    { value: -1, label: "Something else…" },
  ]);
  if (choice === undefined) return undefined;
  return suggested[choice] ?? ui.input(question);
}

/** What the user needs to decide; the rest is one menu option away. */
function formatDefinitionSummary(task: Task, wrap: FlowUI["wrap"]): string {
  const bulletList = (items: string[]) => wrap(items.map((item) => `• ${item}`).join("\n"));
  const files = allowedFiles(task.body);
  const assumed = assumptions(task.body);
  return [
    `\n${task.meta.id}  ${task.meta.title}`,
    `\nDone when\n${bulletList(criteria(task.body).map((criterion) => criterion.text))}`,
    ...(files.length ? [`\nFiles it may change\n${bulletList(files)}`] : []),
    ...(assumed.length ? [`\n⚠ Assumed without asking you\n${bulletList(assumed)}`] : []),
  ].join("\n");
}

function formatDefinition(task: Task, wrap: FlowUI["wrap"]): string {
  const filled = [...parseSections(task.body)].filter(([title, content]) => content && title !== "History");
  return filled.map(([title, content]) => `\n${title}\n${wrap(content)}`).join("\n");
}

// Implementation

async function offerImplementation(dependencies: FlowDependencies, task: Task): Promise<boolean> {
  const { id } = task.meta;
  const choice = await dependencies.ui.choose(`${id} is approved. Build it now?`, [
    { value: "build", label: "Build" },
    { value: "later", label: "Not now" },
  ]);
  return choice === "build" && startImplementation(dependencies, id);
}

async function startImplementation(
  { workspace, sendToAgent, isolation, ui }: FlowDependencies,
  id: string,
): Promise<boolean> {
  // Before moving the task, so a failure leaves it ready to retry.
  if (isolation) ui.print(await isolation.createWorktree(id));
  const started = transition(workspace.registry.load(id), "in_progress", {
    methodology: workspace.methodology,
  });
  if (!started.ok) throw new Error(started.reasons.join("; "));
  workspace.registry.save(started.task);
  return sendToAgent(
    `[Weldon] The user approved ${id} and it is in_progress. Implement it now, run the tests, commit and request verify.`,
  );
}

// Review

async function reviewResult(dependencies: FlowDependencies, task: Task): Promise<boolean> {
  const { id } = task.meta;
  dependencies.ui.print("\nRunning checks...");
  const checks = await dependencies.runChecks(id);
  for (const check of checks)
    dependencies.ui.print(`${check.passed ? "✔" : "✘"} ${check.check}: ${check.command}`);
  const failed = checks.filter((check) => !check.passed);
  return failed.length > 0 ? offerFix(dependencies, id, failed) : acceptOrReject(dependencies, id);
}

async function offerFix(
  { workspace, ui, sendToAgent }: FlowDependencies,
  id: string,
  failed: CheckResult[],
): Promise<boolean> {
  const report = failed.map((check) => `${check.check} failed:\n${check.output.slice(-2000)}`).join("\n");
  ui.print(report);
  const choice = await ui.choose("Checks failed. What now?", [
    { value: "fix", label: "Ask the agent to fix it" },
    { value: "later", label: "Decide later" },
  ]);
  if (choice !== "fix") return false;
  rejectResult(workspace, id, `checks failed: ${failed.map((check) => check.check).join(", ")}`);
  return sendToAgent(`[Weldon] ${id} is in_progress again.\n${report}\nFix it, commit and request verify.`);
}

async function acceptOrReject(dependencies: FlowDependencies, id: string): Promise<boolean> {
  const { workspace, ui, isolation } = dependencies;
  if (Object.keys(workspace.methodology.checks).length === 0) {
    ui.print("Warning: no checks are configured, so nothing was executed. Add them with `weldon init`.");
  }
  const task = workspace.registry.load(id);
  const shortDiff = taskDiff(workspace, task);
  const fullDiff = taskDiff(workspace, task, Infinity);
  const showDiff = (diff: string) => (ui.diff ? ui.diff(diff) : ui.print(diff));
  showDiff(shortDiff);
  ui.print(
    `Acceptance criteria:\n${criteria(task.body)
      .map((criterion) => `  - ${criterion.text}`)
      .join("\n")}`,
  );

  let choice: string | undefined;
  do {
    choice = await ui.choose("Accepting confirms every criterion above is met.", [
      {
        value: "accept",
        label: isolation && task.meta.branch ? isolation.deliveryLabel : "Accept",
        hint: "mark the task as done",
      },
      { value: "reject", label: "Reject", hint: "say what is wrong and the agent fixes it" },
      ...(shortDiff === fullDiff
        ? []
        : [{ value: "full", label: "Show all the changes", hint: "part of them is hidden" }]),
      { value: "later", label: "Decide later" },
    ]);
    if (choice === "full") showDiff(fullDiff);
  } while (choice === "full");

  if (choice === "accept") acceptAndDeliver(dependencies, id);
  if (choice !== "reject") return false;
  const reason = await ui.input("What is wrong?");
  return reason ? rejectAndAskForFix(dependencies, id, reason) : false;
}

function acceptAndDeliver({ workspace, ui, userName, isolation }: FlowDependencies, id: string): void {
  const result = acceptResult(workspace, id, userName);
  ui.print(result.ok ? `${id} is done.` : `Not done: ${result.reasons.join("; ")}`);
  if (!result.ok) return;
  const delivered = isolation?.deliver(id);
  if (delivered) ui.print(delivered);
  // The session is free to work on another task.
  workspace.activeTaskId = undefined;
}

export async function rejectAndAskForFix(
  { workspace, sendToAgent }: FlowDependencies,
  id: string,
  reason: string,
): Promise<boolean> {
  rejectResult(workspace, id, reason);
  return sendToAgent(
    `[Weldon] The user rejected the result of ${id}: ${reason}. It is in_progress. Fix it, commit and request verify.`,
  );
}
