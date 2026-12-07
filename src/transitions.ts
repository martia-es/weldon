import type { Condition, Methodology } from "./methodology.ts";
import { addHistory, allowedFiles, criteria, definitionHash, openQuestions, sections, type Approval, type Status, type Task } from "./task.ts";

const ALLOWED: Record<Status, Status[]> = {
  backlog: ["definition"],
  definition: ["todo"],
  todo: ["in_progress", "definition"],
  in_progress: ["verify", "definition"],
  verify: ["done", "in_progress"],
  done: [],
};

export interface Context {
  methodology: Methodology;
  /** Current code revision. Without it, revision-bound conditions fail. */
  revision?: string;
  now?: Date;
}

export type TransitionResult = { ok: true; task: Task } | { ok: false; reasons: string[] };

function hasApproval(task: Task, kind: Approval["kind"], revision: string | undefined): boolean {
  return task.meta.approvals.some((a) => a.kind === kind && !a.invalidated && a.revision === revision);
}

/** Returns why a condition is unmet, or undefined when it passes. */
function unmet(condition: Condition, task: Task, context: Context): string | undefined {
  const section = (name: string) => (sections(task.body).get(name) ? undefined : `Section "${name}" is empty`);
  switch (condition) {
    case "problem":
      return section("Problem");
    case "expected_outcome":
      return section("Expected outcome");
    case "scope":
      return section("Scope");
    case "verification_plan":
      return section("Verification plan");
    case "deliverable":
      return section("Deliverable");
    case "acceptance_criteria":
      return criteria(task.body).length > 0 ? undefined : "No acceptance criteria listed";
    case "files":
      return allowedFiles(task.body).length > 0 ? undefined : 'Section "Files" lists no files';
    case "commits":
      return task.meta.commits.length > 0 ? undefined : "No commit is linked";
    case "criteria_checked": {
      const all = criteria(task.body);
      return all.length > 0 && all.every((c) => c.checked) ? undefined : "Not every acceptance criterion is checked";
    }
    case "checks_passed": {
      const failing = Object.entries(context.methodology.checks).filter(([check, command]) => {
        const latest = task.meta.verifications.findLast(
          (v) => v.check === check && v.command === command && v.revision === context.revision,
        );
        return latest?.exit_code !== 0;
      });
      return failing.length === 0 ? undefined : `Checks not passed on this revision: ${failing.map(([n]) => n).join(", ")}`;
    }
    case "approval:definition":
      return hasApproval(task, "definition", definitionHash(task)) ? undefined : "The definition is not approved";
    case "approval:result":
      return hasApproval(task, "result", context.revision) ? undefined : "The result is not approved for this revision";
  }
}

export function transition(task: Task, to: Status, context: Context): TransitionResult {
  const from = task.meta.status;
  if (task.meta.blocked) return { ok: false, reasons: [`Task is blocked: ${task.meta.blocked.reason}`] };
  if (!ALLOWED[from].includes(to)) return { ok: false, reasons: [`Cannot move from ${from} to ${to}`] };

  const gatesFor = (status: Status) =>
    context.methodology.types[task.meta.type]?.gates?.[status] ?? context.methodology.gates[status] ?? [];
  const goingBack = to === "definition" ? from !== "backlog" : from === "verify" && to === "in_progress";
  // The definition may have been edited since it entered To Do, so starting work checks it again.
  const conditions = goingBack ? [] : gatesFor(to === "in_progress" ? "todo" : to);
  const reasons = conditions.flatMap((c) => unmet(c, task, context) ?? []);
  if (reasons.length > 0) return { ok: false, reasons };

  const approvals =
    to === "definition"
      ? task.meta.approvals.map((a) => ({ ...a, invalidated: true }))
      : task.meta.approvals;
  const date = (context.now ?? new Date()).toISOString().slice(0, 10);
  return {
    ok: true,
    task: { meta: { ...task.meta, status: to, approvals }, body: addHistory(task.body, `${date} ${from} → ${to}`) },
  };
}

/** Only the human interface may call this; it must never be exposed as a model tool. */
export function approve(task: Task, kind: Approval["kind"], by: string, context: Context): Task {
  const expected: Status = kind === "definition" ? "definition" : "verify";
  if (task.meta.status !== expected) throw new Error(`A ${kind} is approved in ${expected}, not ${task.meta.status}`);
  // Not configurable: an unanswered question must never be approved.
  const open = openQuestions(task.body);
  if (kind === "definition" && open.length > 0) throw new Error(`Answer the open questions first: ${open.join(" | ")}`);
  const revision = kind === "definition" ? definitionHash(task) : context.revision;
  if (!revision) throw new Error("Approving a result requires the code revision");
  const at = (context.now ?? new Date()).toISOString();
  return {
    meta: { ...task.meta, approvals: [...task.meta.approvals, { kind, by, at, revision }] },
    body: addHistory(task.body, `${at.slice(0, 10)} ${kind} approved by ${by}`),
  };
}

/** Approves the definition and tries to move it to todo; the approval stands even if a gate fails. */
export function approveDefinition(task: Task, by: string, context: Context): { approved: Task; result: TransitionResult } {
  const approved = approve(task, "definition", by, context);
  return { approved, result: transition(approved, "todo", context) };
}

export function setBlocked(task: Task, blocked: Task["meta"]["blocked"], now = new Date()): Task {
  if (blocked && ["backlog", "done"].includes(task.meta.status)) throw new Error(`Cannot block a ${task.meta.status} task`);
  const entry = `${now.toISOString().slice(0, 10)} ${blocked ? `blocked: ${blocked.reason}` : "unblocked"}`;
  return { meta: { ...task.meta, blocked }, body: addHistory(task.body, entry) };
}
