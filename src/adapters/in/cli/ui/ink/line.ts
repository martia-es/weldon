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

/** The line after a key press. */
export function edit(line: Line, input: string, key: Partial<Key>, history: string[] = []): Line {
  if (key.upArrow || key.downArrow) return browseHistory(line, key.upArrow ? -1 : 1, history);
  return moveCursor(line, input, key) ?? deleteText(line, input, key) ?? typeText(line, input, key);
}

function browseHistory(line: Line, direction: -1 | 1, history: string[]): Line {
  const next = (line.at ?? history.length) + direction;
  if (next < 0) return line;
  if (next >= history.length) return EMPTY;
  return set(history[next]!, history[next]!.length, next);
}

/** Undefined when the key does not move the cursor. */
function moveCursor(line: Line, input: string, key: Partial<Key>): Line | undefined {
  const { text, cursor } = line;
  if (key.leftArrow) return { ...line, cursor: Math.max(0, cursor - 1) };
  if (key.rightArrow) return { ...line, cursor: Math.min(text.length, cursor + 1) };
  if (key.home || (key.ctrl && input === "a")) return { ...line, cursor: 0 };
  if (key.end || (key.ctrl && input === "e")) return { ...line, cursor: text.length };
}

/** Undefined when the key does not delete. */
function deleteText({ text, cursor }: Line, input: string, key: Partial<Key>): Line | undefined {
  const before = text.slice(0, cursor);
  const after = text.slice(cursor);
  // Terminals send the same code for Backspace and Delete in many setups.
  if (key.backspace || key.delete) return set(before.slice(0, -1) + after, Math.max(0, cursor - 1));
  if (key.ctrl && input === "u") return set(after, 0);
  if (key.ctrl && input === "w") {
    const kept = before.replace(/\S*\s*$/, "");
    return set(kept + after, kept.length);
  }
}

function typeText(line: Line, input: string, key: Partial<Key>): Line {
  const { text, cursor } = line;
  if (key.ctrl || key.meta || key.escape || key.tab || !input) return line;
  // Pasted text stays in one line.
  const typed = input.replace(/\r\n?|\n|\t/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
  return set(text.slice(0, cursor) + typed + text.slice(cursor), cursor + typed.length);
}
