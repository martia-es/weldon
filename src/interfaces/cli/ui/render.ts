// Keeps the conversation readable: one activity line while the agent works, then only its answer.
import { styleText } from "node:util";
import type { Message } from "../../../agent/provider.ts";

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

/** A past conversation as it looked live: what the user wrote and the answers, without the steps. */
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

/** Collects one reply of the agent. Intermediate steps are appended to `log` instead of being shown. */
export function reply(log: string[] = [], out: NodeJS.WriteStream = process.stdout) {
  let text = "";
  let wroteTask = false;
  const before = log.length;
  let steps = 0;
  const note = () => {
    if (text.trim()) log.push(styleText("gray", wrap(text.trim())));
    text = "";
  };
  const erase = () => out.isTTY && out.write("\r\x1b[2K");
  const activity = (label: string) => {
    erase();
    if (out.isTTY) out.write(styleText("gray", `⋯ ${label}`));
  };
  activity("Thinking");
  return {
    text(delta: string) {
      text += delta;
    },
    tool(name: string, output: string, isError: boolean) {
      // Text before a tool call is the model narrating its steps.
      note();
      log.push(step(name, output, isError));
      steps++;
      wroteTask ||= name === "update_task" && !isError;
      if (MILESTONES.has(name) && !isError) {
        erase();
        out.write(`${styleText("green", "✔")} ${output.split("\n")[0]!.slice(0, width() - 2)}\n`);
      }
      activity(ACTIVITY[name] ?? "Working");
    },
    get wroteTask() {
      return wroteTask;
    },
    /** `show` is false when Weldon is about to present the same information itself. */
    finish(show = true) {
      erase();
      const answer = show ? text.trim() : "";
      if (show) text = "";
      else note();
      if (log.length > before) {
        const label = steps ? `${steps} step${steps === 1 ? "" : "s"}` : "model notes";
        out.write(`${styleText("magenta", `▸ ${label}`)} ${styleText("gray", "· Ctrl+O to expand")}\n`);
      }
      if (answer) out.write(`\n${format(answer)}\n`);
    },
  };
}
