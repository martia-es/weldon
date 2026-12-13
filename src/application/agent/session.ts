// The conversation.
import type { Message } from "../../ports/language-model.ts";
import type { SessionRepository } from "../../ports/session-repository.ts";

/** With a store, what it already holds is loaded, to continue it. */
export class Session {
  /** Everything said. What the model receives is `messagesForModel()`. */
  readonly messages: Message[] = [];
  /** Summary standing in for the first `from` messages. */
  compaction: { summary: string; from: number } | undefined;
  /** Files the session changed and has not committed, with a hash of each. */
  uncommittedFiles: Record<string, string> = {};
  private readonly store: SessionRepository | undefined;

  constructor(store?: SessionRepository) {
    this.store = store;
    for (const entry of store?.load() ?? []) {
      if (entry.type === "compaction") {
        this.compaction = { summary: entry.summary, from: entry.from };
        continue;
      }
      if (entry.type === "pending") {
        this.uncommittedFiles = entry.files;
        continue;
      }
      const { message } = entry;
      // Failed replies stay stored but are never sent back to the model.
      if (
        message.role === "assistant" &&
        (message.stopReason === "error" || message.stopReason === "aborted")
      )
        continue;
      this.messages.push(message);
    }
  }

  addMessage(message: Message): void {
    this.messages.push(message);
    this.store?.append({ type: "message", message });
  }

  /** Kept on disk for the record, but never sent back to the model. */
  saveFailedReply(message: Message): void {
    this.store?.append({ type: "message", message });
  }

  saveSummary(summary: string, from: number): void {
    this.compaction = { summary, from };
    this.store?.append({ type: "compaction", summary, from });
  }

  saveUncommittedFiles(files: Record<string, string>): void {
    if (JSON.stringify(files) === JSON.stringify(this.uncommittedFiles)) return;
    this.uncommittedFiles = files;
    this.store?.append({ type: "pending", files });
  }

  /** Spent on the replies kept in the conversation. */
  totalUsage(): { tokens: number; cost: number } {
    const total = { tokens: 0, cost: 0 };
    for (const message of this.messages) {
      if (message.role !== "assistant") continue;
      total.tokens += message.usage.totalTokens;
      total.cost += message.usage.cost.total;
    }
    return total;
  }

  messagesForModel(): Message[] {
    if (!this.compaction) return this.messages;
    const { summary, from } = this.compaction;
    // Thinking is tied to the history it was produced with, which is no longer sent.
    const recent = this.messages
      .slice(from)
      .map((message) =>
        message.role === "assistant"
          ? { ...message, content: message.content.filter((block) => block.type !== "thinking") }
          : message,
      );
    return [harnessMessage(`Summary of the earlier conversation:\n${summary}`), ...recent];
  }
}

/** Tells the model about something the user did through a command, which it otherwise cannot see. */
export function harnessMessage(text: string): Message {
  return { role: "user", content: `[Weldon] ${text}`, timestamp: Date.now() };
}

export function approvalMessage(taskId: string, outcome: string): Message {
  return harnessMessage(`The user ran /approve on ${taskId}. ${outcome}`);
}
