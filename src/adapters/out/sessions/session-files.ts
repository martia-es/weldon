// Sessions as append-only JSONL files, one per session.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { Session } from "../../../application/agent/session.ts";
import type {
  SessionEntry,
  SessionRepository,
  SessionSummary,
} from "../../../application/sessions/session-repository.ts";

export function sessionFile(path: string): SessionRepository {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  let parentId: string | null = null;
  // A write cut halfway leaves no newline, and the next entry would be glued to it.
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  let separator = text && !text.endsWith("\n") ? "\n" : "";
  return {
    load() {
      if (!existsSync(path)) return [];
      const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
      // A damaged line is skipped, so it does not take the rest of the session with it.
      return lines.flatMap((line) => {
        let entry: SessionEntry & { id: string };
        try {
          entry = JSON.parse(line);
        } catch {
          return [];
        }
        parentId = entry.id;
        return [entry];
      });
    },
    append({ type, ...data }) {
      const id = randomUUID();
      const entry = { type, id, parentId, timestamp: new Date().toISOString(), ...data };
      appendFileSync(path, `${separator}${JSON.stringify(entry)}\n`, { mode: 0o600 });
      separator = "";
      parentId = id;
    },
  };
}

/** Sessions stored in `dir`, most recently used first. */
export function listSessions(dir: string): SessionSummary[] {
  const files = existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".jsonl")) : [];
  return files
    .map((file) => {
      const path = join(dir, file);
      const asked = new Session(sessionFile(path)).messages.flatMap((message) =>
        message.role === "user" &&
        typeof message.content === "string" &&
        !message.content.startsWith("[Weldon]")
          ? [message.content.replace(/\s+/g, " ").trim()]
          : [],
      );
      return {
        id: file.slice(0, -".jsonl".length),
        used: statSync(path).mtime,
        title: asked[0] ?? "(no messages)",
        last: asked.at(-1) ?? "",
      };
    })
    .sort((a, b) => b.used.getTime() - a.used.getTime());
}
