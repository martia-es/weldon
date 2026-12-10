// The setup and init questions, asked in the terminal.
import * as clack from "@clack/prompts";
import type { Option, SetupPrompter } from "../../../../application/onboarding/setup-prompter.ts";

export type { Option };

async function answered<T>(pending: Promise<T | symbol>): Promise<T> {
  const answer = await pending;
  if (clack.isCancel(answer)) {
    clack.cancel("Cancelled.");
    process.exit(130);
  }
  return answer as T;
}

export function terminalPrompter(): SetupPrompter {
  if (!process.stdin.isTTY) throw new Error("This command asks questions: run it in an interactive terminal");
  return {
    say: (text) => clack.log.message(text.trim()),
    choose: <T>(message: string, options: Option<T>[]) =>
      answered<T>(
        clack.select<T>({
          message: message.trim(),
          options: options as Parameters<typeof clack.select<T>>[0]["options"],
        }),
      ),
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
      const answer = await answered<string | undefined>(
        clack.text({ message: message.trim(), placeholder: fallback, defaultValue: fallback }),
      );
      return answer?.trim() || fallback;
    },
    confirm: (message, initialValue = true) =>
      answered<boolean>(clack.confirm({ message: message.trim(), initialValue })),
    async secret(message) {
      return (await answered<string | undefined>(clack.password({ message: message.trim() })))?.trim() ?? "";
    },
  };
}
