import type { Workspace } from "../core/workspace.ts";

export async function bash(workspace: Pick<Workspace, "root" | "runner">, command: string, signal?: AbortSignal): Promise<string> {
  const { code, output } = await workspace.runner.run({
    argv: ["/bin/bash", "-c", command], cwd: workspace.root, signal, question: `Run without sandbox?\n${command}`, action: "command",
  });
  if (code !== 0) throw new Error(`Exit code ${code}\n${output}`);
  return output || "(no output)";
}
