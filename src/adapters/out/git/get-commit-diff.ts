import { gitCommand } from "./git-command.ts";
export const getCommitDiff = (root: string, hash: string) =>
  gitCommand(root, "show", "--stat", "--patch", "--format=commit %h %s", hash);
