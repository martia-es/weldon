import { compactIfNeeded } from "./compact.ts";
import type { Session } from "./session.ts";
import type { AssistantMessage, Message, ModelProvider } from "../../ports/model.ts";
import { systemPrompt } from "./prompt.ts";
import { allowedTools, runTool } from "./tools/index.ts";
import { activeTask, type Workspace } from "../workspace.ts";
import { observedProvider } from "../telemetry.ts";
import { pendingWork } from "../baseline.ts";

export interface RunOptions {
  provider: ModelProvider;
  workspace: Workspace;
  session: Session;
  signal: AbortSignal;
  onText?: (delta: string) => void;
  onTool?: (name: string, output: string, isError: boolean) => void;
  onToolStart?: (name: string, args: Record<string, unknown>) => void;
  maxSteps?: number;
  /** Replaces the base instructions, to evaluate other prompts. */
  instructions?: string;
}

/** True when the step limit stopped the agent before it finished. */
export async function runTurn(input: string, options: RunOptions): Promise<boolean> {
  const { telemetry } = options.workspace;
  if (!telemetry) return converse(input, options);
  const end = telemetry.start("turn", "turn", input);
  const before = options.session.messages.length;
  try {
    const limited = await converse(input, { ...options, provider: observedProvider(options.provider, telemetry) });
    end({ output: said(options.session.messages.slice(before)) });
    return limited;
  } catch (error) {
    end({ failed: true, output: String(error) });
    throw error;
  }
}

/** What the user read: the text of every reply. */
function said(messages: Message[]): string {
  return messages
    .flatMap((message) => (message.role === "assistant" ? message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])) : []))
    .join("\n\n");
}

async function converse(input: string, options: RunOptions): Promise<boolean> {
  const { provider, workspace, session, signal } = options;
  const maxSteps = options.maxSteps ?? workspace.methodology.max_steps ?? 20;
  workspace.turn = (workspace.turn ?? 0) + 1;
  session.add({ role: "user", content: input, timestamp: Date.now() });

  for (let step = 0; step < maxSteps && !signal.aborted; step++) {
    let reply: AssistantMessage | undefined;
    // Rebuilt on every step so state changes apply to the next request.
    const system = systemPrompt(workspace, options.instructions);
    const tools = allowedTools(activeTask(workspace));
    if (await compactIfNeeded(provider, session, system.length + JSON.stringify(tools).length, signal)) {
      options.onTool?.("compact", "Earlier conversation summarized", false);
    }
    if (signal.aborted) return false;
    const request = { system, messages: session.context(), tools, signal };
    for await (const event of provider.stream(request)) {
      if (event.type === "text") options.onText?.(event.delta);
      else reply = event.message;
    }
    if (!reply) throw new Error("The model returned no response");
    if (reply.stopReason === "error" || reply.stopReason === "aborted") {
      session.add(reply, false); // kept on disk, not sent back to the model
      if (reply.stopReason === "error") throw new Error(reply.errorMessage ?? "Model request failed");
      return false;
    }
    session.add(reply);

    const calls = reply.content.filter((block) => block.type === "toolCall");
    if (calls.length === 0) return false;
    for (const call of calls) {
      let output: string;
      let isError = true;
      if (signal.aborted) output = "Cancelled by the user";
      else if (reply.stopReason === "length") output = "Not executed: the response was truncated. Repeat the call.";
      else {
        options.onToolStart?.(call.name, call.arguments);
        const end = workspace.telemetry?.start("tool", call.name, call.arguments);
        try {
          output = await runTool(workspace, call.name, call.arguments, signal);
          isError = false;
        } catch (error) {
          output = error instanceof Error ? error.message : String(error);
        }
        end?.({ failed: isError, output });
      }
      options.onTool?.(call.name, output, isError);
      session.add({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: [{ type: "text", text: output }], isError, timestamp: Date.now() });
    }
    // With worktrees the work is apart from the user's, so there is nothing to tell apart.
    if (!workspace.worktrees) session.leave(pendingWork(workspace));
  }
  if (signal.aborted) return false;
  options.onText?.("\n[Step limit reached]");
  return true;
}
