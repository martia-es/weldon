// Editing of the input line. Pure, so it can be tested without a terminal.
import type { Key } from "ink";

export interface Line {
  text: string;
  cursor: number;
  /** Position in the history while browsing it. */
  at?: number;
}

export const EMPTY: Line = { text: "", cursor: 0 };

const set = (text: string, cursor = text.length, at?: number): Line => ({ text, cursor, at });

export function edit(line: Line, input: string, key: Partial<Key>, history: string[] = []): Line {
  const { text, cursor, at } = line;
  const before = text.slice(0, cursor);
  const after = text.slice(cursor);
  if (key.upArrow || key.downArrow) {
    const next = (at ?? history.length) + (key.upArrow ? -1 : 1);
    if (next < 0) return line;
    return next >= history.length ? EMPTY : set(history[next]!, history[next]!.length, next);
  }
  if (key.leftArrow) return { ...line, cursor: Math.max(0, cursor - 1) };
  if (key.rightArrow) return { ...line, cursor: Math.min(text.length, cursor + 1) };
  if (key.home || (key.ctrl && input === "a")) return { ...line, cursor: 0 };
  if (key.end || (key.ctrl && input === "e")) return { ...line, cursor: text.length };
  // Terminals send the same code for Backspace and Delete in many setups.
  if (key.backspace || key.delete) return set(before.slice(0, -1) + after, Math.max(0, cursor - 1));
  if (key.ctrl && input === "u") return set(after, 0);
  if (key.ctrl && input === "w") {
    const kept = before.replace(/\S*\s*$/, "");
    return set(kept + after, kept.length);
  }
  if (key.ctrl || key.meta || key.escape || key.tab || !input) return line;
  // Pasted text stays in one line.
  const typed = input.replace(/\r\n?|\n|\t/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
  return set(before + typed + after, cursor + typed.length);
}
