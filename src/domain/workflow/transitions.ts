import {
  type Approval,
  addHistory,
  allowedFiles,
  criteria,
  definitionHash,
  isClosed,
  openQuestions,
  parseSections,
  replaceSection,
  type Status,
  type Task,
} from "../task/task.ts";
import type { Condition, Methodology } from "./methodology.ts";

const ALLOWED_TRANSITIONS: Record<Status, Status[]> = {
  backlog: ["definition"],
  definition: ["todo"],
  todo: ["in_progress", "definition"],
  in_progress: ["verify", "definition"],
  verify: ["done", "in_progress"],
  done: [],
  cancelled: [],
};

export interface TransitionContext {
  methodology: Methodology;
  /** Current code revision. Without it, revision-bound conditions fail. */
  revision?: string;
  now?: Date;
}

export type TransitionResult = { ok: true; task: Task } | { ok: false; reasons: string[] };

function hasApproval(task: Task, kind: Approval["kind"], revision: string | undefined): boolean {
  return task.meta.approvals.some((a) => a.kind === kind && !a.invalidated && a.revision === revision);
}

const emptySection = (task: Task, name: string) =>
  parseSections(task.body).get(name) ? undefined : `Section "${name}" is empty`;

function uncheckedCriteria(task: Task): string | undefined {
  const all = criteria(task.body);
  const isComplete = all.length > 0 && all.every((criterion) => criterion.checked);
  return isComplete ? undefined : "Not every acceptance criterion is checked";
}

/** Each check must have passed, with its current command, on the current revision. */
function failingChecks(task: Task, { methodology, revision }: TransitionContext): string | undefined {
  const failing = Object.entries(methodology.checks).filter(([check, command]) => {
    const latest = task.meta.verifications.findLast(
      (v) => v.check === check && v.command === command && v.revision === revision,
    );
    return latest?.exit_code !== 0;
  });
  if (failing.length === 0) return undefined;
  return `Checks not passed on this revision: ${failing.map(([name]) => name).join(", ")}`;
}

/** Why each condition is unmet, or undefined when it passes. */
const UNMET_REASONS: Record<Condition, (task: Task, context: TransitionContext) => string | undefined> = {
  problem: (task) => emptySection(task, "Problem"),
  expected_outcome: (task) => emptySection(task, "Expected outcome"),
  scope: (task) => emptySection(task, "Scope"),
  verification_plan: (task) => emptySection(task, "Verification plan"),
  deliverable: (task) => emptySection(task, "Deliverable"),
  acceptance_criteria: (task) =>
    criteria(task.body).length > 0 ? undefined : "No acceptance criteria listed",
  files: (task) => (allowedFiles(task.body).length > 0 ? undefined : 'Section "Files" lists no files'),
  commits: (task) =>
    task.meta.commits.length > (task.meta.reopened?.commits ?? 0) ? undefined : "No commit is linked",
  criteria_checked: uncheckedCriteria,
  checks_passed: failingChecks,
  "approval:definition": (task) =>
    hasApproval(task, "definition", definitionHash(task)) ? undefined : "The definition is not approved",
  "approval:result": (task, context) =>
    hasApproval(task, "result", context.revision)
      ? undefined
      : "The result is not approved for this revision",
};

export const unmetReason = (condition: Condition, task: Task, context: TransitionContext) =>
  UNMET_REASONS[condition](task, context);

export function transition(task: Task, to: Status, context: TransitionContext): TransitionResult {
  const from = task.meta.status;
  if (task.meta.blocked) return { ok: false, reasons: [`Task is blocked: ${task.meta.blocked.reason}`] };
  if (!ALLOWED_TRANSITIONS[from].includes(to))
    return { ok: false, reasons: [`Cannot move from ${from} to ${to}`] };

  const gatesFor = (status: Status) =>
    context.methodology.types[task.meta.type]?.gates?.[status] ?? context.methodology.gates[status] ?? [];
  const goingBack = to === "definition" ? from !== "backlog" : from === "verify" && to === "in_progress";
  // The definition may have been edited since it entered To Do, so starting work checks it again.
  const conditions = goingBack ? [] : gatesFor(to === "in_progress" ? "todo" : to);
  const reasons = conditions.flatMap((c) => unmetReason(c, task, context) ?? []);
  if (reasons.length > 0) return { ok: false, reasons };

  const approvals =
    to === "definition" ? task.meta.approvals.map((a) => ({ ...a, invalidated: true })) : task.meta.approvals;
  const date = (context.now ?? new Date()).toISOString().slice(0, 10);
  return {
    ok: true,
    task: {
      meta: { ...task.meta, status: to, approvals },
      body: addHistory(task.body, `${date} ${from} → ${to}`),
    },
  };
}

/** Only the human interface may call this; it must never be exposed as a model tool. */
export function approve(task: Task, kind: Approval["kind"], by: string, context: TransitionContext): Task {
  const expected: Status = kind === "definition" ? "definition" : "verify";
  if (task.meta.status !== expected)
    throw new Error(`A ${kind} is approved in ${expected}, not ${task.meta.status}`);
  // Not configurable: an unanswered question must never be approved.
  const open = openQuestions(task.body);
  if (kind === "definition" && open.length > 0)
    throw new Error(`Answer the open questions first: ${open.join(" | ")}`);
  const revision = kind === "definition" ? definitionHash(task) : context.revision;
  if (!revision) throw new Error("Approving a result requires the code revision");
  const at = (context.now ?? new Date()).toISOString();
  return {
    meta: { ...task.meta, approvals: [...task.meta.approvals, { kind, by, at, revision }] },
    body: addHistory(task.body, `${at.slice(0, 10)} ${kind} approved by ${by}`),
  };
}

/** Approves the definition and tries to move it to todo; the approval stands even if a gate fails. */
export function approveDefinition(
  task: Task,
  by: string,
  context: TransitionContext,
): { approved: Task; result: TransitionResult } {
  const approved = approve(task, "definition", by, context);
  return { approved, result: transition(approved, "todo", context) };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function setBlocked(task: Task, blocked: Task["meta"]["blocked"], now = new Date()): Task {
  const { status } = task.meta;
  if (blocked && (status === "backlog" || isClosed(status))) throw new Error(`Cannot block a ${status} task`);
  if (!blocked && !task.meta.blocked) throw new Error("The task is not blocked");
  const entry = `${now.toISOString().slice(0, 10)} ${blocked ? `blocked: ${oneLine(blocked.reason)} (until: ${oneLine(blocked.unblock_when)})` : "unblocked"}`;
  return { meta: { ...task.meta, blocked }, body: addHistory(task.body, entry) };
}

export function cancelTask(task: Task, reason: string, now = new Date()): Task {
  const { status } = task.meta;
  if (isClosed(status)) throw new Error(`Cannot cancel a ${status} task`);
  const entry = `${now.toISOString().slice(0, 10)} ${status} → cancelled: ${oneLine(reason)}`;
  return { meta: { ...task.meta, status: "cancelled", blocked: null }, body: addHistory(task.body, entry) };
}

/** Back to definition: the approval, the criteria and, if delivered, the commits no longer count. */
export function reopenTask(task: Task, reason: string, now = new Date()): Task {
  const { status, branch, pr } = task.meta;
  if (!isClosed(status)) throw new Error(`Only done or cancelled tasks can be reopened, not ${status}`);
  const delivered = status === "done";
  const meta: Task["meta"] = {
    ...task.meta,
    status: "definition",
    approvals: task.meta.approvals.map((a) => ({ ...a, invalidated: true })),
    reopened: {
      times: (task.meta.reopened?.times ?? 0) + 1,
      commits: delivered ? task.meta.commits.length : (task.meta.reopened?.commits ?? 0),
    },
  };
  // A delivered branch is finished; cancelled work continues where it was.
  if (delivered) {
    delete meta.branch;
    delete meta.base;
    delete meta.pr;
  }
  const previous = delivered && branch ? ` (delivered in ${pr ?? branch})` : "";
  const criteriaText = parseSections(task.body).get("Acceptance criteria");
  const body = criteriaText
    ? replaceSection(task.body, "Acceptance criteria", criteriaText.replace(/- \[[xX]\]/g, "- [ ]"))
    : task.body;
  return {
    meta,
    body: addHistory(
      body,
      `${now.toISOString().slice(0, 10)} ${status} → definition, reopened: ${oneLine(reason)}${previous}`,
    ),
  };
}
