// Keeps the conversation readable: the model's words as they arrive, and one activity line instead of its steps.
import { styleText } from "node:util";
import type { Message } from "../../../../ports/model.ts";

const width = () => Math.min(process.stdout.columns || 80, 88);

/** Wraps long lines, keeping the indentation of list items. */
export function wrap(text: string, max = width(), indent = "  "): string {
  return text
    .split("\n")
    .flatMap((line) => {
      const hanging = indent + " ".repeat(/^\s*(?:(?:[-*•]|\d+\.) )?/.exec(line)![0].length);
      const lines: string[] = [];
      let current = indent + line.match(/^\s*/)![0];
      for (const word of line.trim().split(/\s+/)) {
        if (current.trim() && current.length + word.length + 1 > max) {
          lines.push(current);
          current = hanging;
        }
        current += current.endsWith(" ") || !current ? word : ` ${word}`;
      }
      return [...lines, current.trimEnd()];
    })
    .join("\n");
}

/** The little Markdown models write, shown as terminal styles instead of symbols. */
export function format(markdown: string): string {
  return wrap(markdown.trim().replace(/^#+ /gm, "").replace(/\n{3,}/g, "\n\n"))
    .replace(/\*\*(.+?)\*\*/g, (_, text) => styleText("bold", text))
    .replace(/`([^`\n]+)`/g, (_, text) => styleText("cyan", text));
}

/** A past conversation: what the user wrote and the final answers, without the steps. */
export function history(messages: Message[]): string {
  return messages
    .flatMap((message) => {
      if (message.role === "user") {
        const text = typeof message.content === "string" ? message.content : "";
        return text && !text.startsWith("[Weldon]") ? [`${styleText("cyan", "❯")} ${wrap(text).trimStart()}`] : [];
      }
      // Text next to a tool call is the model narrating its steps.
      if (message.role !== "assistant" || message.content.some((block) => block.type === "toolCall")) return [];
      const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      return text.trim() ? [format(text)] : [];
    })
    .join("\n\n");
}

const ACTIVITY: Record<string, string> = {
  list_files: "Reading the code",
  search: "Reading the code",
  read_file: "Reading the code",
  update_task: "Writing the task",
  ask_question: "Writing the task",
  answer_question: "Writing the task",
  edit_file: "Editing files",
  bash: "Running commands",
};
// Worth keeping on screen once the activity line is gone.
const MILESTONES = new Set(["create_task", "git_commit"]);

/** One intermediate step, as shown when expanded. */
function step(name: string, output: string, isError: boolean): string {
  const lines = output.trim().split("\n");
  const shown = lines.slice(0, 8).map((line) => `    ${line.slice(0, width() - 4)}`);
  if (lines.length > 8) shown.push(`    … ${lines.length - 8} more lines`);
  return `${styleText(isError ? "yellow" : "magenta", `  ${isError ? "✘" : "•"} ${name}`)}\n${styleText("gray", shown.join("\n"))}`;
}

/** `wrap` and `format` for text that arrives in pieces: each word is written once it is complete. */
function typewriter(write: (chunk: string) => void, max = width()) {
  let pending = "";
  let column = 0;
  let hanging = "  ";
  let bold = false;
  let code = false;
  const styled = (word: string) =>
    word
      .split(/(\*\*|`)/)
      .map((part) => {
        if (part === "**") bold = !bold;
        else if (part === "`") code = !code;
        else if (part) return code ? styleText("cyan", part) : bold ? styleText("bold", part) : part;
        return "";
      })
      .join("");
  const word = (text: string) => {
    if (column && column + text.length + 1 > max) {
      write(`\n${hanging}`);
      column = hanging.length;
    } else {
      write(column ? " " : "  ");
      column += column ? 1 : 2;
      if (column === 2 && /^([-*•]|\d+\.)$/.test(text)) hanging = " ".repeat(text.length + 3);
    }
    write(styled(text));
    column += text.length;
  };
  const newline = () => {
    write("\n");
    column = 0;
    hanging = "  ";
  };
  return {
    push(delta: string) {
      pending += delta;
      for (let match; (match = /^([^\s]*)([ \t\r]+|\n)/.exec(pending)); pending = pending.slice(match[0].length)) {
        if (match[1] && !(column === 0 && /^#+$/.test(match[1]))) word(match[1]);
        if (match[2] === "\n") newline();
      }
    },
    end() {
      if (pending) word(pending);
      pending = "";
      if (column) newline();
      bold = code = false;
    },
  };
}

/** Shows one reply of the agent as it arrives. Its steps are appended to `log` instead of being shown. */
export function reply(log: string[] = [], out: NodeJS.WriteStream = process.stdout) {
  let steps = 0;
  let writing = false;
  const erase = () => out.isTTY && out.write("\r\x1b[2K");
  const activity = (label: string) => {
    erase();
    if (out.isTTY) out.write(styleText("gray", `⋯ ${label}`));
  };
  const words = typewriter((chunk) => out.write(chunk));
  const endText = () => {
    if (writing) words.end();
    writing = false;
  };
  activity("Thinking");
  return {
    text(delta: string) {
      if (!writing) {
        if (!delta.trim()) return;
        erase();
        out.write("\n");
        writing = true;
        delta = delta.trimStart();
      }
      words.push(delta);
    },
    tool(name: string, output: string, isError: boolean) {
      endText();
      log.push(step(name, output, isError));
      steps++;
      if (MILESTONES.has(name) && !isError) {
        erase();
        out.write(`${styleText("green", "✔")} ${output.split("\n")[0]!.slice(0, width() - 2)}\n`);
      }
      activity(ACTIVITY[name] ?? "Working");
    },
    finish() {
      // The activity line is only on screen when no text is being written.
      if (!writing) erase();
      endText();
      if (steps) out.write(`${styleText("magenta", `▸ ${steps} step${steps === 1 ? "" : "s"}`)} ${styleText("gray", "· Ctrl+O to expand")}\n`);
    },
  };
}
