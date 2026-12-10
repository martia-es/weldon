import type { Option } from "../onboarding/setup-prompter.ts";

/** Port: how the human is shown things and asked to decide. */
export interface TaskDecisionUI {
  print(text: string): void;
  /** Shows code changes. `print` is used when absent. */
  diff?(text: string): void;
  /** Breaks long lines to fit where they are shown. */
  wrap(text: string): string;
  /** Undefined when the user dismisses the menu. */
  choose<T>(question: string, options: Option<T>[]): Promise<T | undefined>;
  input(question: string): Promise<string | undefined>;
}
