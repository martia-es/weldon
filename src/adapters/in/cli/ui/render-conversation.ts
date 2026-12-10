// Keeps the conversation readable: the model's words as they arrive, and one activity line instead of its steps.
import { stripVTControlCharacters, styleText } from "node:util";
import type { Message } from "../../../../application/models/language-model.ts";

const width = () => Math.min(process.stdout.columns || 80, 88);

/** What the user wrote, as a highlighted bar. */
export const userLine = (text: string) => styleText(["bgBlue", "whiteBright", "bold"], ` ❯ ${text} `);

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
  return wrap(
    markdown
      .trim()
      .replace(/^#+ /gm, "")
      .replace(/\n{3,}/g, "\n\n"),
  )
    .replace(/\*\*(.+?)\*\*/g, (_, text) => styleText("bold", text))
    .replace(/`([^`\n]+)`/g, (_, text) => styleText("cyan", text))
    .split("\n")
    .map((line) => styleText("whiteBright", line))
    .join("\n");
}

/** A past conversation: what the user wrote and the final answers, without the steps. */
export function history(messages: Message[]): string {
  return messages
    .flatMap((message) => {
      if (message.role === "user") {
        const text = typeof message.content === "string" ? message.content : "";
        return text && !text.startsWith("[Weldon]") ? [userLine(wrap(text).trimStart())] : [];
      }
      // Text next to a tool call is the model narrating its steps.
      if (message.role !== "assistant" || message.content.some((block) => block.type === "toolCall"))
        return [];
      const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      return text.trim() ? [format(text)] : [];
    })
    .join("\n\n");
}

const ACTIVITY: Record<string, string> = {
  list_files: "Reading the code",
  search: "Searching the code",
  read_file: "Reading",
  update_task: "Writing the task",
  ask_question: "Writing the task",
  answer_question: "Writing the task",
  edit_file: "Editing",
  bash: "Running",
  git_commit: "Committing",
};

/** What a tool is about to do, with the file or command it works on. */
function describe(name: string, args: Record<string, unknown>): string {
  const label = ACTIVITY[name] ?? "Working";
  const target = args.command ?? args.path;
  return typeof target === "string" ? `${label}: ${target.replace(/\s+/g, " ")}` : label;
}

const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
let activityPaused = false;

/** Freezes the activity line while the user is asked something. Returns how to resume it. */
export function pauseActivity(): () => void {
  activityPaused = true;
  return () => {
    activityPaused = false;
  };
}

/** An animated line saying what is going on and for how long, so work never looks stopped. */
export function activityLine(out: NodeJS.WriteStream = process.stdout) {
  let timer: NodeJS.Timeout | undefined;
  let label = "";
  let since = 0;
  let frame = 0;
  const draw = () => {
    if (activityPaused) return;
    const seconds = Math.floor((Date.now() - since) / 1000);
    const time = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    const tail = ` · ${time} · Esc to stop`;
    const text = label.slice(0, Math.max(10, width() - tail.length - 3));
    out.write(
      `\r\x1b[2K${styleText("magenta", FRAMES[frame++ % FRAMES.length]!)} ${text}${styleText("gray", tail)}`,
    );
  };
  return {
    show(next: string) {
      if (!out.isTTY) return;
      label = next;
      since = Date.now();
      draw();
      timer ??= setInterval(draw, 120).unref();
    },
    hide() {
      if (!timer) return;
      clearInterval(timer);
      timer = undefined;
      out.write("\r\x1b[2K");
    },
  };
}
// Worth keeping on screen once the activity line is gone.
const MILESTONES = new Set(["create_task", "git_commit"]);

/** One intermediate step, as shown when expanded. */
function formatStep(name: string, output: string, isError: boolean): string {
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
  const styleFor = (): Parameters<typeof styleText>[0] => {
    if (code) return "cyan";
    return bold ? ["whiteBright", "bold"] : "whiteBright";
  };
  const styled = (word: string) =>
    word
      .split(/(\*\*|`)/)
      .map((part) => {
        if (part === "**") bold = !bold;
        else if (part === "`") code = !code;
        else if (part) return styleText(styleFor(), part);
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
      const nextWord = () => /^([^\s]*)([ \t\r]+|\n)/.exec(pending);
      for (let match = nextWord(); match; match = nextWord()) {
        const [all, text, space] = match;
        const isHeadingMark = column === 0 && /^#+$/.test(text!);
        if (text && !isHeadingMark) word(text);
        if (space === "\n") newline();
        pending = pending.slice(all.length);
      }
    },
    end() {
      if (pending) word(pending);
      pending = "";
      if (column) newline();
      bold = false;
      code = false;
    },
  };
}

/** Shows one reply of the agent as it arrives. Its steps are appended to `log` instead of being shown. */
export function replyRenderer(log: string[] = [], out: NodeJS.WriteStream = process.stdout) {
  let steps = 0;
  let writing = false;
  const activity = activityLine(out);
  let block = "";
  const write = (chunk: string) => {
    block += chunk;
    out.write(chunk);
  };
  const words = typewriter(write);
  const endText = () => {
    if (writing) words.end();
    writing = false;
  };
  // Text followed by a tool call was not the final answer: repaint it gray, if it is still on screen.
  const grayOutNarration = () => {
    endText();
    const rows = block.split("\n").length - 1;
    if (out.isTTY && block && rows < (out.rows || 24))
      out.write(`\x1b[${rows}A\r\x1b[J${styleText("gray", stripVTControlCharacters(block))}`);
    block = "";
  };
  activity.show("Thinking");
  return {
    text(delta: string) {
      if (!writing) {
        if (!delta.trim()) return;
        activity.hide();
        out.write("\n");
        writing = true;
        delta = delta.trimStart();
      }
      words.push(delta);
    },
    toolStart(name: string, args: Record<string, unknown>) {
      grayOutNarration();
      activity.show(describe(name, args));
    },
    tool(name: string, output: string, isError: boolean) {
      grayOutNarration();
      log.push(formatStep(name, output, isError));
      steps++;
      if (MILESTONES.has(name) && !isError) {
        activity.hide();
        out.write(`${styleText("green", "✔")} ${output.split("\n")[0]!.slice(0, width() - 2)}\n`);
      }
      activity.show("Thinking");
    },
    finish() {
      activity.hide();
      endText();
      if (steps)
        out.write(
          `${styleText("magenta", `▸ ${steps} step${steps === 1 ? "" : "s"}`)} ${styleText("gray", "· Ctrl+O to expand")}\n`,
        );
    },
  };
}
