// Temporary line-based interface to try the agent until the Ink interface exists.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { approvalNotice, notice, runTurn, Session } from "./agent.ts";
import { dirtyFiles } from "./code-tools.ts";
import { loadMethodology } from "./methodology.ts";
import { loadProvider } from "./provider.ts";
import { TaskRegistry } from "./registry.ts";
import { assumptions, criteria, openQuestions, serializeTask } from "./task.ts";
import { activate, activeTask, type Workspace } from "./workspace.ts";
import { approveDefinition } from "./transitions.ts";
import { acceptResult, rejectResult, runChecks, taskDiff } from "./verify.ts";

const root = process.cwd();
const { provider, name } = loadProvider();
const sessionId = randomUUID().slice(0, 8);
const workspace: Workspace = {
  root,
  registry: new TaskRegistry(root),
  methodology: loadMethodology(root),
  sessionId,
  baseline: new Set(dirtyFiles(root)),
  confirm: async (question) => (await terminal.question(`${question} [y/N] `)).trim().toLowerCase() === "y",
  revision() {
    try {
      return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      return undefined;
    }
  },
};
const session = new Session(join(homedir(), ".weldon", "sessions", root.replace(/[/\\:]/g, "-"), `${sessionId}.jsonl`));
const terminal = createInterface({ input: process.stdin, output: process.stdout });
let running: AbortController | undefined;
terminal.on("SIGINT", () => (running ? running.abort() : terminal.close()));
terminal.on("close", () => process.exit(0));

console.log(`weldon · ${name} · /board /task <id> /approve /reject <reason> /quit`);
for (;;) {
  const task = activeTask(workspace);
  const input = (await terminal.question(`\n${task ? `${task.meta.id} · ${task.meta.status}` : "no task"} > `)).trim();
  const [command, argument] = input.split(/\s+/);
  try {
    if (!input) continue;
    else if (command === "/quit") break;
    else if (command === "/board") {
      for (const t of workspace.registry.list()) console.log(`${t.meta.id}  ${t.meta.blocked ? "blocked" : t.meta.status}  ${t.meta.title}`);
    } else if (command === "/task") {
      activate(workspace, argument ?? "");
      console.log(serializeTask(activeTask(workspace)!));
    } else if (command === "/reject") {
      const reason = input.slice("/reject".length).trim();
      if (!task || !reason) {
        console.log("Usage, with a task in verify: /reject <reason>");
        continue;
      }
      rejectResult(workspace, task.meta.id, reason);
      console.log("Back to in_progress.");
      session.add(notice(`The user rejected the result of ${task.meta.id}: ${reason}. The task is in_progress.`));
    } else if (command === "/approve" && task?.meta.status === "verify") {
      running = new AbortController();
      console.log("Running checks...");
      const checks = await runChecks(workspace, task.meta.id, running.signal);
      running = undefined;
      for (const c of checks) console.log(`${c.passed ? "✔" : "✘"} ${c.check}: ${c.command}`);
      const failed = checks.filter((c) => !c.passed);
      if (failed.length > 0) {
        const report = failed.map((c) => `${c.check} failed:\n${c.output.slice(-2000)}`).join("\n");
        console.log(`${report}\nUse /reject <reason> to send it back.`);
        session.add(notice(report));
        continue;
      }
      if (Object.keys(workspace.methodology.checks).length === 0) {
        console.log("Warning: no checks are configured in .weldon/methodology.md, so nothing was executed.");
      }
      console.log(taskDiff(workspace, task));
      console.log("Acceptance criteria:");
      for (const c of criteria(task.body)) console.log(`  [${c.checked ? "x" : " "}] ${c.text}`);
      const answer = await terminal.question(`Accept ${task.meta.id}, confirming every criterion above is met? [y/N] `);
      if (answer.trim().toLowerCase() !== "y") continue;
      const result = acceptResult(workspace, task.meta.id, userInfo().username);
      console.log(result.ok ? `${task.meta.id} is done.` : `Not done: ${result.reasons.join("; ")}`);
      // The session is free to work on another task.
      if (result.ok) workspace.activeTaskId = undefined;
    } else if (command === "/approve") {
      if (task?.meta.status !== "definition") {
        console.log("Only a task in definition or verify can be approved.");
        continue;
      }
      const open = openQuestions(task.body);
      if (open.length > 0) {
        console.log(`Cannot approve, unanswered questions:\n- ${open.join("\n- ")}`);
        continue;
      }
      console.log(serializeTask(task));
      const assumed = assumptions(task.body);
      if (assumed.length > 0) console.log(`Assumed without asking you:\n- ${assumed.join("\n- ")}\n`);
      if ((await terminal.question(`Approve the definition of ${task.meta.id}? [y/N] `)).trim().toLowerCase() !== "y") continue;
      const context = { methodology: workspace.methodology };
      const { approved, result } = approveDefinition(task, userInfo().username, context);
      workspace.registry.save(result.ok ? result.task : approved);
      const outcome = result.ok ? "Approved and moved to todo." : `Approved, still missing: ${result.reasons.join("; ")}`;
      console.log(outcome);
      session.add(approvalNotice(task.meta.id, outcome));
    } else if (command!.startsWith("/")) console.log(`Unknown command: ${command}`);
    else {
      running = new AbortController();
      await runTurn(input, {
        provider,
        workspace,
        session,
        signal: running.signal,
        onText: (delta) => process.stdout.write(delta),
        onTool: (tool, output, isError) => console.log(`\n[${tool}${isError ? " ✘" : ""}] ${output.split("\n")[0]!.slice(0, 120)}`),
      });
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
  } finally {
    running = undefined;
  }
}
terminal.close();
