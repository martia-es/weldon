// Port: where the conversation is kept.
import type { Message } from "../models/language-model.ts";

export type SessionEntry =
  | { type: "message"; message: Message }
  | { type: "compaction"; summary: string; from: number }
  | { type: "pending"; files: Record<string, string> };

export interface SessionRepository {
  load(): SessionEntry[];
  append(entry: SessionEntry): void;
}

export interface SessionSummary {
  id: string;
  used: Date;
  /** What the user first asked for. */
  title: string;
  /** What the user wrote last. */
  last: string;
}
