// Verification and acceptance. Run by the harness for the human; none of this is a model tool.
import { execFileSync } from "node:child_process";
import { dirtyFiles } from "./code-tools.ts";
import { hasSandbox, run, sandboxCommand } from "./sandbox.ts";
import { addHistory, criteria, replaceSection, sections, type Task } from "../core/task/task.ts";
import { approve, transition, type TransitionResult } from "../core/workflow/transitions.ts";
import type { Workspace } from "../core/workspace.ts";

export interface CheckResult {
  check: string;
  command: string;
  passed: boolean;
  output: string;
}

const CHECK_TIMEOUT_MS = 600_000;

function requiresChecks(workspace: Workspace, task: Task): boolean {
  const gates = workspace.methodology.types[task.meta.type]?.gates?.done ?? workspace.methodology.gates.done ?? [];
  return gates.includes("checks_passed");
}

/** Runs the methodology checks on the committed code and records the results in the task. */
export async function runChecks(workspace: Workspace, id: string, signal?: AbortSignal): Promise<CheckResult[]> {
  const task = workspace.registry.load(id);
  if (task.meta.status !== "verify") throw new Error(`Checks run in verify, not ${task.meta.status}`);
  if (!requiresChecks(workspace, task)) return [];

  // Otherwise the evidence would not describe the revision it is recorded against.
  const dirty = dirtyFiles(workspace.root).filter((file) => !file.split("/").includes(".weldon"));
  if (dirty.length > 0) throw new Error(`Commit or stash these changes before verifying: ${dirty.join(", ")}`);
  const revision = workspace.revision();
  if (!revision) throw new Error("Verification needs a Git repository with a commit");

  const results: CheckResult[] = [];
  for (const [check, command] of Object.entries(workspace.methodology.checks)) {
    let argv = ["/bin/bash", "-c", command];
    if (hasSandbox()) argv = sandboxCommand(workspace.root, argv);
    else if (!(await workspace.confirm?.(`Run without sandbox?\n${command}`))) throw new Error("The user did not allow the check");
    const { code, output } = await run(argv, workspace.root, signal, CHECK_TIMEOUT_MS);
    results.push({ check, command, passed: code === 0, output });
    const current = workspace.registry.load(id);
    current.meta.verifications.push({ check, command, exit_code: code, revision, at: new Date().toISOString() });
    workspace.registry.save(current);
  }
  return results;
}

/** The diff of the commits linked to the task, for the human to review. */
export function taskDiff(workspace: Workspace, task: Task, maxLines = 300): string {
  // What was delivered before a reopening has already been reviewed.
  const commits = task.meta.commits.slice(task.meta.reopened?.commits ?? 0);
  if (commits.length === 0) return "No commits are linked to this task.";
  const lines = commits.flatMap((hash) =>
    execFileSync("git", ["show", "--stat", "--patch", "--format=commit %h %s", hash], { cwd: workspace.root })
      .toString()
      .split("\n"),
  );
  if (lines.length <= maxLines) return lines.join("\n");
  return `${lines.slice(0, maxLines).join("\n")}\n… ${lines.length - maxLines} more lines: git show ${commits.join(" ")}`;
}

/**
 * The human accepts the result. Accepting attests every acceptance criterion, so the interface must show them first.
 * Nothing is saved when a gate still fails.
 */
export function acceptResult(workspace: Workspace, id: string, by: string): TransitionResult {
  const task = workspace.registry.load(id);
  const context = { methodology: workspace.methodology, revision: workspace.revision() };
  let body = task.body;
  if (criteria(body).some((c) => !c.checked)) {
    body = replaceSection(body, "Acceptance criteria", (sections(body).get("Acceptance criteria") ?? "").replace(/- \[ \]/g, "- [x]"));
  }
  const result = transition(approve({ ...task, body }, "result", by, context), "done", context);
  if (result.ok) workspace.registry.save(result.task);
  return result;
}

/** Sends the task back to in_progress, keeping the reason in its history. */
export function rejectResult(workspace: Workspace, id: string, reason: string): Task {
  const task = workspace.registry.load(id);
  if (task.meta.status !== "verify") throw new Error(`Only a task in verify can be rejected, not ${task.meta.status}`);
  const result = transition(task, "in_progress", { methodology: workspace.methodology });
  if (!result.ok) throw new Error(result.reasons.join("; "));
  const date = new Date().toISOString().slice(0, 10);
  const next = { ...result.task, body: addHistory(result.task.body, `${date} result rejected: ${reason.replace(/\s+/g, " ")}`) };
  workspace.registry.save(next);
  return next;
}
