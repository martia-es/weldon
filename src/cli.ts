// Temporary line-based interface to try the agent until the Ink interface exists.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { runTurn, Session } from "./agent.ts";
import { loadMethodology } from "./methodology.ts";
import { loadProvider } from "./provider.ts";
import { TaskRegistry } from "./registry.ts";
import { serializeTask } from "./task.ts";
import { activate, activeTask, type Workspace } from "./tools.ts";
import { approve, transition } from "./transitions.ts";

const root = process.cwd();
const { provider, name } = loadProvider();
const sessionId = randomUUID().slice(0, 8);
const workspace: Workspace = {
  root,
  registry: new TaskRegistry(root),
  methodology: loadMethodology(root),
  sessionId,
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

console.log(`weldon · ${name} · /board /task <id> /approve /quit`);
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
    } else if (command === "/approve") {
      if (task?.meta.status !== "definition") {
        console.log("Only a task in definition can be approved for now.");
        continue;
      }
      console.log(serializeTask(task));
      if ((await terminal.question(`Approve the definition of ${task.meta.id}? [y/N] `)).trim().toLowerCase() !== "y") continue;
      const context = { methodology: workspace.methodology };
      const approved = approve(task, "definition", userInfo().username, context);
      const result = transition(approved, "todo", context);
      workspace.registry.save(result.ok ? result.task : approved);
      console.log(result.ok ? "Approved and moved to todo." : `Approved, still missing: ${result.reasons.join("; ")}`);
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
