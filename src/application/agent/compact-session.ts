// Keeps the conversation within the model limit by summarizing its older part.

import type { Message, ModelProvider } from "../../ports/language-model.ts";
import type { Session } from "./session.ts";

const SUMMARY_INSTRUCTIONS = `Summarize this conversation between a user and a coding agent, so the agent can continue without it.
Keep what the user asked for and decided, in their words where it matters; the files read or changed and what was learned from them; errors still unsolved; and what was about to be done.
The active task is provided separately, so do not copy it. Write in the language of the user. Reply only with the summary.`;

// Rough, on purpose: about four characters per token, whatever the model.
const charsToTokens = (chars: number) => chars / 4;
const estimateTokens = (message: Message) => charsToTokens(JSON.stringify(message).length);

/** Where the recent part starts. A tool result cannot be separated from its call. */
function findRecentStart(messages: Message[], tokenBudget: number): number {
  let recentStart = 0;
  let total = 0;
  for (let i = messages.length - 1; i > 0; i--) {
    total += estimateTokens(messages[i]!);
    if (messages[i]!.role === "toolResult") continue;
    // The latest exchange is kept even when it alone exceeds the budget.
    if (recentStart && total > tokenBudget) break;
    recentStart = i;
  }
  return recentStart;
}

function toTranscriptLine(message: Message): string {
  if (typeof message.content === "string") return `${message.role}: ${message.content}`;
  const parts = message.content.map((block) =>
    block.type === "text"
      ? block.text
      : block.type === "toolCall"
        ? `[${block.name} ${JSON.stringify(block.arguments).slice(0, 500)}]`
        : "",
  );
  const text = parts.filter(Boolean).join("\n");
  return `${message.role}: ${message.role === "toolResult" ? text.slice(0, 2_000) : text}`;
}

/** Summarizes older messages when the next request would pass 70% of the window. */
export async function compactIfNeeded(
  provider: ModelProvider,
  session: Session,
  overhead: number,
  signal: AbortSignal,
): Promise<boolean> {
  const contextWindow = provider.contextWindow;
  if (!contextWindow) return false;
  const used = session
    .messagesForModel()
    .reduce((sum, message) => sum + estimateTokens(message), charsToTokens(overhead));
  if (used < contextWindow * 0.7) return false;

  const summarizedCount = session.compaction?.from ?? 0;
  const recentStart = findRecentStart(session.messages, contextWindow * 0.25);
  if (recentStart <= summarizedCount) return false;

  const previousSummary = session.compaction ? `Previous summary:\n${session.compaction.summary}\n\n` : "";
  // Limited to about half the window, dropping the oldest, so this request fits too.
  const transcript = session.messages
    .slice(summarizedCount, recentStart)
    .map(toTranscriptLine)
    .join("\n")
    .slice(-contextWindow * 2);
  const request = {
    system: SUMMARY_INSTRUCTIONS,
    messages: [{ role: "user" as const, content: previousSummary + transcript, timestamp: Date.now() }],
    tools: [],
    signal,
  };
  for await (const event of provider.stream(request)) {
    if (event.type !== "done" || ["error", "aborted"].includes(event.message.stopReason)) continue;
    const summary = event.message.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim();
    if (!summary) return false;
    session.saveSummary(summary, recentStart);
    return true;
  }
  // A failed summary is not fatal: the full conversation is sent and tried again later.
  return false;
}
