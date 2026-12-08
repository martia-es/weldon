// The conversation.
import type { Message } from "../../ports/model.ts";
import type { SessionEntry, SessionStore } from "../../ports/session-store.ts";

/** With a store, what it already holds is loaded, to continue it. */
export class Session {
  /** Everything said. What the model receives is `context()`. */
  readonly messages: Message[] = [];
  /** Summary standing in for the first `from` messages. */
  compaction: { summary: string; from: number } | undefined;
  /** Uncommitted changes the session left, by file. */
  left: Record<string, string> = {};
  private readonly store: SessionStore | undefined;

  constructor(store?: SessionStore) {
    this.store = store;
    for (const entry of store?.load() ?? []) {
      if (entry.type === "compaction") {
        this.compaction = { summary: entry.summary, from: entry.from };
        continue;
      }
      if (entry.type === "pending") {
        this.left = entry.files;
        continue;
      }
      const { message } = entry;
      // Failed replies stay stored but are never sent back to the model.
      if (message.role === "assistant" && (message.stopReason === "error" || message.stopReason === "aborted")) continue;
      this.messages.push(message);
    }
  }

  add(message: Message, record = true): void {
    if (record) this.messages.push(message);
    this.store?.append({ type: "message", message });
  }

  compact(summary: string, from: number): void {
    this.compaction = { summary, from };
    this.store?.append({ type: "compaction", summary, from });
  }

  leave(files: Record<string, string>): void {
    if (JSON.stringify(files) === JSON.stringify(this.left)) return;
    this.left = files;
    this.store?.append({ type: "pending", files });
  }

  /** Spent on the replies kept in the conversation. */
  usage(): { tokens: number; cost: number } {
    const total = { tokens: 0, cost: 0 };
    for (const message of this.messages) {
      if (message.role !== "assistant") continue;
      total.tokens += message.usage.totalTokens;
      total.cost += message.usage.cost.total;
    }
    return total;
  }

  context(): Message[] {
    if (!this.compaction) return this.messages;
    const { summary, from } = this.compaction;
    // Thinking is tied to the history it was produced with, which is no longer sent.
    const recent = this.messages.slice(from).map((m) => (m.role === "assistant" ? { ...m, content: m.content.filter((block) => block.type !== "thinking") } : m));
    return [notice(`Summary of the earlier conversation:\n${summary}`), ...recent];
  }
}

/** Tells the model about something the user did through a command, which it otherwise cannot see. */
export function notice(text: string): Message {
  return { role: "user", content: `[Weldon] ${text}`, timestamp: Date.now() };
}

export function approvalNotice(taskId: string, outcome: string): Message {
  return notice(`The user ran /approve on ${taskId}. ${outcome}`);
}
