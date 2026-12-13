import { allowsNetwork } from "../../domain/workflow/methodology.ts";
import type { Workspace } from "../workflow/workspace.ts";

export async function bash(
  workspace: Pick<Workspace, "root" | "runner" | "methodology">,
  command: string,
  signal?: AbortSignal,
  readOnly = false,
): Promise<string> {
  const { code, output } = await workspace.runner.run({
    argv: ["/bin/bash", "-c", command],
    cwd: workspace.root,
    signal,
    question: `Run without sandbox?\n${command}`,
    action: "command",
    allowNetwork: allowsNetwork(workspace.methodology),
    readOnly,
  });
  if (code !== 0) throw new Error(`Exit code ${code}\n${output}`);
  return output || "(no output)";
}
