import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { AssistantMessage, Message, ModelProvider } from "./provider.ts";
import { serializeTask } from "./task.ts";
import { activeTask, allowedTools, runTool, type Workspace } from "./tools.ts";

const INSTRUCTIONS = `You are Weldon. You help the user define software work before it is built.
Capture each need as a task and move it to definition right away. In definition, investigate the project first, then ask only the open decisions, a few at a time.
Record answers in the task. Never invent decisions for the user. When you ask, include your recommendation; if the user accepts it, that is their decision: record it. Before asking for approval, re-read the whole task and fix or ask about contradictions between scope, exclusions, decisions and acceptance criteria.
Only the user can approve: ask them to type /approve.
You cannot modify code yet.`;

/** Append-only JSONL transcript. */
export class Session {
  readonly messages: Message[] = [];
  private parentId: string | null = null;
  private readonly path: string | undefined;

  constructor(path?: string) {
    this.path = path;
    if (path) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  }

  add(message: Message, record = true): void {
    if (record) this.messages.push(message);
    if (!this.path) return;
    const id = randomUUID();
    const entry = { type: "message", id, parentId: this.parentId, timestamp: new Date().toISOString(), message };
    appendFileSync(this.path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    this.parentId = id;
  }
}

export interface RunOptions {
  provider: ModelProvider;
  workspace: Workspace;
  session: Session;
  signal: AbortSignal;
  onText?: (delta: string) => void;
  onTool?: (name: string, output: string, isError: boolean) => void;
  maxSteps?: number;
}

function systemPrompt(workspace: Workspace): string {
  const task = activeTask(workspace);
  const parts = [INSTRUCTIONS, workspace.methodology.guidance];
  parts.push(task ? `Active task:\n${serializeTask(task)}` : "There is no active task.");
  return parts.filter(Boolean).join("\n\n");
}

export async function runTurn(input: string, options: RunOptions): Promise<void> {
  const { provider, workspace, session, signal, maxSteps = 20 } = options;
  session.add({ role: "user", content: input, timestamp: Date.now() });

  for (let step = 0; step < maxSteps && !signal.aborted; step++) {
    let reply: AssistantMessage | undefined;
    // Rebuilt on every step so state changes apply to the next request.
    const request = { system: systemPrompt(workspace), messages: session.messages, tools: allowedTools(activeTask(workspace)), signal };
    for await (const event of provider.stream(request)) {
      if (event.type === "text") options.onText?.(event.delta);
      else reply = event.message;
    }
    if (!reply) throw new Error("The model returned no response");
    if (reply.stopReason === "error" || reply.stopReason === "aborted") {
      session.add(reply, false); // kept on disk, not sent back to the model
      if (reply.stopReason === "error") throw new Error(reply.errorMessage ?? "Model request failed");
      return;
    }
    session.add(reply);

    const calls = reply.content.filter((block) => block.type === "toolCall");
    if (calls.length === 0) return;
    for (const call of calls) {
      let output: string;
      let isError = true;
      if (signal.aborted) output = "Cancelled by the user";
      else if (reply.stopReason === "length") output = "Not executed: the response was truncated. Repeat the call.";
      else {
        try {
          output = runTool(workspace, call.name, call.arguments);
          isError = false;
        } catch (error) {
          output = error instanceof Error ? error.message : String(error);
        }
      }
      options.onTool?.(call.name, output, isError);
      session.add({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: [{ type: "text", text: output }], isError, timestamp: Date.now() });
    }
  }
  if (!signal.aborted) options.onText?.("\n[Step limit reached]");
}
