// Questions for the setup and init wizards. An interface, so tests can script the answers.
import * as clack from "@clack/prompts";

import type { Option } from "../../../application/flow.ts";

export type { Option };

export interface Prompter {
  say(text: string): void;
  /** Pick one. The first option is preselected. */
  choose<T>(question: string, options: Option<T>[]): Promise<T>;
  /** Tick any number. All options start ticked. */
  checklist<T>(question: string, options: Option<T>[]): Promise<T[]>;
  input(question: string, fallback?: string): Promise<string>;
  confirm(question: string, fallback?: boolean): Promise<boolean>;
  /** Typed characters are masked. */
  secret(question: string): Promise<string>;
}

async function answered<T>(pending: Promise<T | symbol>): Promise<T> {
  const answer = await pending;
  if (clack.isCancel(answer)) {
    clack.cancel("Cancelled.");
    process.exit(130);
  }
  return answer as T;
}

export function terminalPrompter(): Prompter {
  if (!process.stdin.isTTY) throw new Error("This command asks questions: run it in an interactive terminal");
  return {
    say: (text) => clack.log.message(text.trim()),
    choose: <T>(message: string, options: Option<T>[]) =>
      answered<T>(clack.select<T>({ message: message.trim(), options: options as Parameters<typeof clack.select<T>>[0]["options"] })),
    checklist: <T>(message: string, options: Option<T>[]) =>
      answered<T[]>(
        clack.multiselect<T>({
          message: message.trim(),
          options: options as Parameters<typeof clack.select<T>>[0]["options"],
          initialValues: options.map((o) => o.value),
          required: false,
        }),
      ),
    async input(message, fallback = "") {
      const answer = await answered<string | undefined>(clack.text({ message: message.trim(), placeholder: fallback, defaultValue: fallback }));
      return answer?.trim() || fallback;
    },
    confirm: (message, initialValue = true) => answered<boolean>(clack.confirm({ message: message.trim(), initialValue })),
    async secret(message) {
      return (await answered<string | undefined>(clack.password({ message: message.trim() })))?.trim() ?? "";
    },
  };
}
