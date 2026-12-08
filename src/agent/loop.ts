import { compactIfNeeded } from "./compact.ts";
import type { Session } from "./session.ts";
import type { AssistantMessage, Message, ModelProvider } from "./provider.ts";
import { serializeTask } from "../core/task/task.ts";
import { allowedTools, runTool } from "./tools/index.ts";
import { activeTask, type Workspace } from "../core/workspace.ts";

export const INSTRUCTIONS = `You are Weldon. You help the user define software work and then build it.
Always write in the language of the user's latest message, also between tool calls. Reply briefly: at most 8 lines and 3 questions. Do not repeat what is already in the task or narrate each tool call.
As soon as the user states a need, however vague, create the task, move it to definition and read the project code, before asking anything.
Before filling the definition, check what the request leaves undecided that changes the behavior. You must ask about: any value, limit, count or duration the request does not state; output formats; fields that do not exist in the code; what a vague word means (large, old, best, clean); and which cases a rule covers. "It is the usual convention" is not a reason to decide these.
Assume an answer only when the existing code or data already shows it, or when it just keeps the current behavior; then add a line starting with "Assumed:" to Decisions, so the user sees it before approving. A clear request needs no questions: do not ask about extra edge cases, input validation, file placement or style, and keep the current behavior there.
Record each question with ask_question before writing it to the user, never only in the chat, a few at a time, and record the user's replies with answer_question. Before approval, list in "Files" what will change.
Record answers in the task. Never invent other decisions for the user. When you ask, include your recommendation, as the first option; if the user accepts it, that is their decision: record it. Before asking for approval, re-read the whole task and fix or ask about contradictions between scope, exclusions, decisions and acceptance criteria.
Only the user can approve. Once the definition is complete, Weldon shows them an approval menu: do not ask them to type commands.
Messages starting with "[Weldon]" come from the harness, not the user: follow them and keep writing in the user's language.
Code can only change while the task is in_progress.
If a task cannot advance, for example because another one must be done first, block it with block_task, create the missing task and tell the user. Unblock it only once that is resolved. Cancel or reopen a task only when the work calls for it, and say why.
While implementing, stay within the approved scope; if it must change, or something is ambiguous, return the task to definition and ask.
Run the project tests, commit with git_commit, then request verify.`;

export interface RunOptions {
  provider: ModelProvider;
  workspace: Workspace;
  session: Session;
  signal: AbortSignal;
  onText?: (delta: string) => void;
  onTool?: (name: string, output: string, isError: boolean) => void;
  maxSteps?: number;
  /** Replaces the base instructions, to evaluate other prompts. */
  instructions?: string;
}

function systemPrompt(workspace: Workspace, instructions: string): string {
  const task = activeTask(workspace);
  const parts = [instructions, workspace.methodology.guidance];
  // Stated in words because models tend to trust earlier conversation over the frontmatter.
  parts.push(task ? `Active task, current state "${task.meta.status}" (this overrides anything said earlier):\n${serializeTask(task)}` : "There is no active task.");
  return parts.filter(Boolean).join("\n\n");
}

export async function runTurn(input: string, options: RunOptions): Promise<void> {
  const { provider, workspace, session, signal, maxSteps = 20 } = options;
  workspace.turn = (workspace.turn ?? 0) + 1;
  session.add({ role: "user", content: input, timestamp: Date.now() });

  for (let step = 0; step < maxSteps && !signal.aborted; step++) {
    let reply: AssistantMessage | undefined;
    // Rebuilt on every step so state changes apply to the next request.
    const system = systemPrompt(workspace, options.instructions ?? INSTRUCTIONS);
    const tools = allowedTools(activeTask(workspace));
    if (await compactIfNeeded(provider, session, system.length + JSON.stringify(tools).length, signal)) {
      options.onTool?.("compact", "Earlier conversation summarized", false);
    }
    if (signal.aborted) return;
    const request = { system, messages: session.context(), tools, signal };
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
          output = await runTool(workspace, call.name, call.arguments, signal);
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
