// Verification and acceptance. Run by the harness for the human; none of this is a model tool.
import {
  addHistory,
  criteria,
  isTaskPath,
  parseSections,
  replaceSection,
  type Task,
} from "../../domain/task/task.ts";
import { allowsNetwork } from "../../domain/workflow/methodology.ts";
import { approve, type TransitionResult, transition } from "../../domain/workflow/transitions.ts";
import { attr } from "../../ports/telemetry.ts";
import { currentCommit, type Workspace } from "./workspace.ts";

export interface CheckResult {
  check: string;
  command: string;
  passed: boolean;
  output: string;
}

const CHECK_TIMEOUT_MS = 600_000;

function requiresChecks(workspace: Workspace, task: Task): boolean {
  const gates =
    workspace.methodology.types[task.meta.type]?.gates?.done ?? workspace.methodology.gates.done ?? [];
  return gates.includes("checks_passed");
}

/** Runs the methodology checks on the committed code and records the results in the task. */
export async function runChecks(
  workspace: Workspace,
  id: string,
  signal?: AbortSignal,
): Promise<CheckResult[]> {
  const task = workspace.registry.load(id);
  if (task.meta.status !== "verify") throw new Error(`Checks run in verify, not ${task.meta.status}`);
  if (!requiresChecks(workspace, task)) return [];

  // Otherwise the evidence would not describe the revision it is recorded against.
  const dirty = workspace.repository
    .uncommittedFiles(workspace.root)
    .filter((file) => !file.split("/").includes(".weldon") && !isTaskPath(file));
  if (dirty.length > 0)
    throw new Error(`Commit or stash these changes before verifying: ${dirty.join(", ")}`);
  const head = currentCommit(workspace);
  if (!head) throw new Error("Verification needs a Git repository with a commit");

  const results: CheckResult[] = [];
  for (const [check, command] of Object.entries(workspace.methodology.checks)) {
    const end = workspace.telemetry?.start("check", `check ${check}`, { [attr.toolArguments]: command });
    const { code, output } = await workspace.runner.run({
      argv: ["/bin/bash", "-c", command],
      cwd: workspace.root,
      signal,
      timeoutMs: CHECK_TIMEOUT_MS,
      question: `Run without sandbox?\n${command}`,
      action: "check",
      allowNetwork: allowsNetwork(workspace.methodology),
    });
    end?.({
      failed: code !== 0,
      attributes: {
        [attr.taskId]: id,
        [attr.checkName]: check,
        [attr.checkCommand]: command,
        [attr.exitCode]: code,
        ...(workspace.sandboxName && { [attr.containerName]: workspace.sandboxName }),
      },
      content: { [attr.toolResult]: output },
    });
    results.push({ check, command, passed: code === 0, output });
    const current = workspace.registry.load(id);
    current.meta.verifications.push({
      check,
      command,
      exit_code: code,
      revision: head,
      at: new Date().toISOString(),
    });
    workspace.registry.save(current);
  }
  return results;
}

/** The diff of the commits linked to the task, for the human to review. */
export function taskDiff(workspace: Workspace, task: Task, maxLines = 300): string {
  // What was delivered before a reopening has already been reviewed.
  const commits = task.meta.commits.slice(task.meta.reopened?.commits ?? 0);
  if (commits.length === 0) return "No commits are linked to this task.";
  const lines = commits.flatMap((hash) => workspace.repository.commitPatch(workspace.root, hash).split("\n"));
  if (lines.length <= maxLines) return lines.join("\n");
  return `${lines.slice(0, maxLines).join("\n")}\n⚠ ${lines.length - maxLines} more lines are NOT shown above.`;
}

/**
 * The human accepts the result. Accepting attests every acceptance criterion, so the interface must show them first.
 * Nothing is saved when a gate still fails.
 */
export function acceptResult(workspace: Workspace, id: string, by: string): TransitionResult {
  const task = workspace.registry.load(id);
  const context = { methodology: workspace.methodology, revision: currentCommit(workspace) };
  let body = task.body;
  if (criteria(body).some((c) => !c.checked)) {
    body = replaceSection(
      body,
      "Acceptance criteria",
      (parseSections(body).get("Acceptance criteria") ?? "").replace(/- \[ \]/g, "- [x]"),
    );
  }
  const result = transition(approve({ ...task, body }, "result", by, context), "done", context);
  if (result.ok) workspace.registry.save(result.task);
  return result;
}

/** Sends the task back to in_progress, keeping the reason in its history. */
export function rejectResult(workspace: Workspace, id: string, reason: string): Task {
  const task = workspace.registry.load(id);
  if (task.meta.status !== "verify")
    throw new Error(`Only a task in verify can be rejected, not ${task.meta.status}`);
  const result = transition(task, "in_progress", { methodology: workspace.methodology });
  if (!result.ok) throw new Error(result.reasons.join("; "));
  const date = new Date().toISOString().slice(0, 10);
  const next = {
    ...result.task,
    body: addHistory(result.task.body, `${date} result rejected: ${reason.replace(/\s+/g, " ")}`),
  };
  workspace.registry.save(next);
  workspace.telemetry?.start("task", "task result rejected", { [attr.approvalReason]: reason })({
    attributes: {
      [attr.taskId]: id,
      [attr.approvalKind]: "result",
      [attr.approvalDecision]: "rejected",
      [attr.approvalRevision]: currentCommit(workspace) ?? "",
    },
  });
  return next;
}
