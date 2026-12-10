import { gitCommand } from "./git-command.ts";
export const getRepositoryRoot = (root: string) => gitCommand(root, "rev-parse", "--show-toplevel").trim();
