// Welcome screen. Colors are dropped when the output is not a terminal or NO_COLOR is set.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { styleText } from "node:util";
import { featuredCommands } from "../user-commands/slash-commands.ts";

const LOGO = ["██    ██    ██", " ██  ████  ██ ", "  ████  ████  "];
const FROM = [86, 182, 255] as const;
const TO = [190, 120, 255] as const;

function gradient(line: string): string {
  const out = process.stdout;
  if (!out.isTTY || process.env.NO_COLOR || !out.hasColors(2 ** 24)) return styleText("cyan", line);
  const chars = [...line].map((char, i) => {
    const rgb = FROM.map((from, c) => Math.round(from + ((TO[c]! - from) * i) / (line.length - 1)));
    return `\x1b[38;2;${rgb.join(";")}m${char}`;
  });
  return `${chars.join("")}\x1b[39m`;
}

const version: string = JSON.parse(
  readFileSync(new URL("../../../../../package.json", import.meta.url), "utf8"),
).version;

/** Logo with up to three lines of text beside it. */
export function logo(details: string[] = []): string {
  const text = [`${styleText("bold", "Weldon")} ${styleText("gray", `v${version}`)}`, ...details];
  return `\n${LOGO.map((line, i) => `  ${gradient(line)}   ${text[i] ?? ""}`).join("\n")}\n`;
}

const STEPS = [
  ["1. Describe", "Say what you need, answer its questions"],
  ["2. Approve", "Pick from the menu and it builds it"],
  ["3. Accept", "Review the diff and checks, accept or reject"],
] as const;

function box(): string {
  const title = "Get started";
  const footer = featuredCommands();
  const width = Math.max(footer.length, ...STEPS.map(([, text]) => 13 + text.length)) + 4;
  const edge = (text: string) => styleText("green", text);
  const row = (plain = "", styled = plain) =>
    `${edge("│")}  ${styled}${" ".repeat(width - 2 - plain.length)}${edge("│")}`;
  return [
    edge(`╭${"─".repeat(width)}╮`),
    row(title, styleText("bold", title)),
    row(),
    ...STEPS.map(([step, text]) =>
      row(`${step.padEnd(13)}${text}`, `${styleText("cyan", step.padEnd(13))}${text}`),
    ),
    row(),
    row(footer, styleText("gray", footer)),
    edge(`╰${"─".repeat(width)}╯`),
  ].join("\n");
}

function methodologyLine(root: string, home: string): string {
  const has = (base: string) => existsSync(join(base, ".weldon", "methodology.md"));
  if (has(root)) return "Methodology: project";
  return `Methodology: ${has(home) ? "personal" : "default"} ${styleText("yellow", "· run `weldon init` for this project")}`;
}

export function welcome(model: string, root: string, home = homedir()): string {
  const folder = root === home || root.startsWith(`${home}/`) ? `~${root.slice(home.length)}` : root;
  return `${logo([`${model} ${styleText("gray", "· weldon setup to change")}`, `${folder} ${styleText("gray", "·")} ${methodologyLine(root, home)}`])}\n${box()}`;
}
