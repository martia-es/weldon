import { gitCommand } from "./git-command.ts";
export const stageFiles = (top: string, files: string[]) => {
  gitCommand(top, "add", "-A", "--", ...files);
};
