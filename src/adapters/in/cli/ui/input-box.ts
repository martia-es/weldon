// Input line under a separator that carries the status. Readline does the editing.
// Nothing is drawn below the cursor: readline erases it whenever it repaints, for example on resize.
import { clearLine, clearScreenDown, cursorTo, moveCursor } from "node:readline";
import type { Interface } from "node:readline/promises";
import { styleText } from "node:util";
import { userLine } from "./render.ts";

const PROMPT = "❯ ";

export async function boxedQuestion(terminal: Interface, status: string, placeholder: string, expand?: () => string): Promise<string> {
  const out = process.stdout;
  if (!out.isTTY || !process.stdin.isTTY) return terminal.question(`\n${status} > `);
  const columns = out.columns || 80;
  const label = `── ${status} `.slice(0, columns - 1);
  out.write(`\n${styleText("gray", label.padEnd(columns - 1, "─"))}\n`);

  const menu = new AbortController();
  const answer = terminal.question(styleText("cyan", PROMPT), { signal: menu.signal });
  const hint = () => {
    // Also erases the placeholder once something is typed.
    if (terminal.cursor === terminal.line.length) clearLine(out, 1);
    if (terminal.line) return;
    out.write(styleText("gray", placeholder.slice(0, columns - PROMPT.length - 1)));
    cursorTo(out, PROMPT.length);
  };
  const onKey = (_: string, key?: { name?: string; ctrl?: boolean }) => {
    if (key?.ctrl && key.name === "o" && expand) {
      clearLine(out, 1);
      out.write(`\n${expand()}\n\n`);
      terminal.prompt(true);
    }
    if (key?.name !== "return" && key?.name !== "enter") hint();
    // A lone "/" opens the command menu. Checked later, so that pasting a path does not.
    setImmediate(() => terminal.line === "/" && menu.abort());
  };
  hint();
  process.stdin.on("keypress", onKey);
  try {
    const text = await answer;
    // The placeholder must not stay behind an empty answer.
    if (!text) clearLine(out, 0);
    else {
      // Repaints what was sent, so it stands out from the replies.
      moveCursor(out, 0, -Math.ceil((PROMPT.length + text.length) / columns));
      cursorTo(out, 0);
      clearScreenDown(out);
      out.write(`${userLine(text)}\n`);
    }
    return text;
  } catch (error) {
    if (!menu.signal.aborted) throw error;
    out.write("\n");
    return "/";
  } finally {
    process.stdin.off("keypress", onKey);
  }
}
