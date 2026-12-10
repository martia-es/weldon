import type { CommandExecutor, RunRequest } from "../../../application/commands/command-executor.ts";
export function createCommit(
  runner: CommandExecutor,
  top: string,
  files: string[],
  message: string,
  options?: Pick<RunRequest, "signal" | "allowNetwork">,
) {
  return runner.run({
    argv: ["git", "--literal-pathspecs", "commit", "-m", message, "--", ...files],
    cwd: top,
    ...options,
    allowGit: true,
    question: `Commit ${files.join(", ")}? Repository hooks will run without sandbox.`,
    action: "commit",
  });
}
