/** Port: the project being set up. */
export interface ProjectSetup {
  root: string;
  /** The home folder is not a project. */
  isHome: boolean;
  /** Where each methodology lives, to tell the user. */
  paths: { project: string; personal: string };
  hasMethodology(): boolean;
  personalMethodology(): string | undefined;
  writeMethodology(content: string): void;
  /** A file of the project, if it can be read. */
  read(name: string): string | undefined;
  ignoresWeldon(): boolean;
  ignoreWeldon(): void;
  hasCommit(): boolean;
}
