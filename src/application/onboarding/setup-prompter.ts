/** A choice offered to the user. */
export interface Option<T> {
  value: T;
  label: string;
  hint?: string;
}

// Port: questions for the setup and init wizards, so tests can script the answers.
export interface SetupPrompter {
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
