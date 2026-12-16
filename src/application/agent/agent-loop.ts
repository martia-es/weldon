// The agent loop: send the conversation to the model, run the tools it asks for, and repeat until it just answers.

import { allowsNetwork } from "../../domain/workflow/methodology.ts";
import type { AssistantMessage, Message, ModelProvider } from "../../ports/language-model.ts";
import { CommandDeclined } from "../../ports/process-executor.ts";
import { attr } from "../../ports/telemetry.ts";
import { uncommittedSessionFiles } from "../git/preexisting-changes.ts";
import { observedProvider } from "../telemetry/observe-application.ts";
import { activeTask, type Workspace } from "../workflow/workspace.ts";
import { compactIfNeeded } from "./compact-session.ts";
import type { Session } from "./session.ts";
import { systemPrompt } from "./system-prompt.ts";
import { allowedToolDefinitions, runTool } from "./tools/tool-registry.ts";

const DEFAULT_MAX_STEPS = 20;

export interface RunOptions {
  provider: ModelProvider;
  workspace: Workspace;
  session: Session;
  signal: AbortSignal;
  onText?: (delta: string) => void;
  onToolStart?: (name: string, args: Record<string, unknown>) => void;
  onToolResult?: (name: string, output: string, isError: boolean) => void;
  maxSteps?: number;
  /** Replaces the base instructions, to evaluate other prompts. */
  instructions?: string;
}

type ToolCallRequest = Extract<AssistantMessage["content"][number], { type: "toolCall" }>;

/** Handles one message from the user. True when the step limit stopped the agent before it finished. */
export async function runTurn(userMessage: string, options: RunOptions): Promise<boolean> {
  const { telemetry } = options.workspace;
  if (!telemetry) return runAgentLoop(userMessage, options);

  const endTrace = telemetry.start("turn", "turn", { [attr.inputMessages]: userMessage });
  const messagesBefore = options.session.messages.length;
  try {
    const provider = observedProvider(options.provider, telemetry);
    const reachedStepLimit = await runAgentLoop(userMessage, { ...options, provider });
    endTrace({
      attributes: { [attr.operation]: "invoke_agent" },
      content: { [attr.outputMessages]: textShownToUser(options.session.messages.slice(messagesBefore)) },
    });
    return reachedStepLimit;
  } catch (error) {
    endTrace({
      failed: true,
      attributes: { [attr.operation]: "invoke_agent" },
      content: { [attr.outputMessages]: String(error) },
    });
    throw error;
  }
}

async function runAgentLoop(userMessage: string, options: RunOptions): Promise<boolean> {
  const { workspace, session, signal } = options;
  const maxSteps = options.maxSteps ?? workspace.methodology.max_steps ?? DEFAULT_MAX_STEPS;
  workspace.turnNumber = (workspace.turnNumber ?? 0) + 1;
  session.addMessage({ role: "user", content: userMessage, timestamp: Date.now() });

  for (let step = 0; step < maxSteps && !signal.aborted; step++) {
    const reply = await requestReply(options);
    if (!reply) return false; // cancelled

    const toolCalls = reply.content.filter((block) => block.type === "toolCall");
    if (toolCalls.length === 0) return false; // final answer

    for (const toolCall of toolCalls) await runToolCall(toolCall, reply, options);
    // With worktrees the work is apart from the user's, so there is nothing to tell apart.
    if (!workspace.worktrees) session.saveUncommittedFiles(uncommittedSessionFiles(workspace));
  }

  if (signal.aborted) return false;
  options.onText?.("\n[Step limit reached]");
  return true;
}

/** Asks the model for its next reply and saves it. Undefined when the user cancelled. */
async function requestReply(options: RunOptions): Promise<AssistantMessage | undefined> {
  const { provider, workspace, session, signal } = options;
  // Rebuilt on every step so state changes apply to the next request.
  const system = systemPrompt(workspace, options.instructions);
  const tools = allowedToolDefinitions(activeTask(workspace));

  const promptSize = system.length + JSON.stringify(tools).length;
  if (await compactIfNeeded(provider, session, promptSize, signal)) {
    options.onToolResult?.("compact", "Earlier conversation summarized", false);
  }
  if (signal.aborted) return undefined;

  let reply: AssistantMessage | undefined;
  for await (const event of provider.stream({
    system,
    messages: session.messagesForModel(),
    tools,
    signal,
  })) {
    if (event.type === "text") options.onText?.(event.delta);
    else reply = event.message;
  }
  if (!reply) throw new Error("The model returned no response");

  if (reply.stopReason === "error" || reply.stopReason === "aborted") {
    session.saveFailedReply(reply);
    if (reply.stopReason === "error") throw new Error(reply.errorMessage ?? "Model request failed");
    return undefined;
  }
  session.addMessage(reply);
  return reply;
}

/** Runs one tool the model asked for, and records the result so the model sees it. */
async function runToolCall(
  toolCall: ToolCallRequest,
  reply: AssistantMessage,
  options: RunOptions,
): Promise<void> {
  const { workspace, session, signal } = options;
  let output: string;
  let isError = true;

  if (signal.aborted) output = "Cancelled by the user";
  else if (reply.stopReason === "length")
    output = "Not executed: the response was truncated. Repeat the call.";
  else {
    options.onToolStart?.(toolCall.name, toolCall.arguments);
    const endTrace = workspace.telemetry?.start("tool", toolCall.name, {
      [attr.toolArguments]: toolCall.arguments,
    });
    let declined = false;
    try {
      output = await runTool(workspace, toolCall.name, toolCall.arguments, signal);
      isError = false;
    } catch (error) {
      declined = error instanceof CommandDeclined;
      output = error instanceof Error ? error.message : String(error);
    }
    endTrace?.({
      failed: isError,
      attributes: {
        [attr.operation]: "execute_tool",
        [attr.toolName]: toolCall.name,
        // Every tool of the task runs in its container, so each one says which, not only commands.
        ...(workspace.sandboxName && { [attr.containerName]: workspace.sandboxName }),
        ...(toolCall.name === "bash" && sandboxFacts(workspace.methodology, declined)),
      },
      content: { [attr.toolResult]: output },
    });
  }

  options.onToolResult?.(toolCall.name, output, isError);
  session.addMessage({
    role: "toolResult",
    toolCallId: toolCall.id,
    toolName: toolCall.name,
    content: [{ type: "text", text: output }],
    isError,
    timestamp: Date.now(),
  });
}

/** The text of every reply in these messages. */
function textShownToUser(messages: Message[]): string {
  return messages
    .flatMap((message) =>
      message.role === "assistant"
        ? message.content.flatMap((block) => (block.type === "text" ? [block.text] : []))
        : [],
    )
    .join("\n\n");
}

/** How a command was isolated: what the user configured, and whether they refused to run it unisolated. */
function sandboxFacts(methodology: Workspace["methodology"], declined: boolean) {
  return {
    [attr.sandboxKind]: methodology.sandbox ?? "local",
    [attr.sandboxNetwork]: methodology.network ?? "setup",
    [attr.sandboxNetworkAllowed]: allowsNetwork(methodology),
    [attr.sandboxDenied]: declined,
  };
}
