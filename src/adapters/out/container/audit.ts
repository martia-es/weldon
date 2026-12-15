// What the agent did inside a task's container, written from outside by Weldon, where the container cannot reach it.
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CommandExecutor } from "../../../ports/process-executor.ts";
import type { ProjectFiles } from "../../../ports/project-files.ts";
import { redact } from "../telemetry/redaction.ts";

/** Where the audit of each task of a project is kept. */
export const auditFolder = (project: string, home = homedir()) =>
  join(home, ".weldon", "audit", project.replace(/[/\\:]/g, "-"));

export type Recorder = (entry: { type: string; [key: string]: unknown }) => void;

/** One line per entry in `commands.jsonl`, with the time. */
export function recorder(folder: string): Recorder {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return (entry) =>
    appendFileSync(
      join(folder, "commands.jsonl"),
      `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`,
      { mode: 0o600 },
    );
}

export function auditedRunner(inner: CommandExecutor, record: Recorder): CommandExecutor {
  return {
    async run(request) {
      const started = Date.now();
      const result = await inner.run(request);
      record({
        type: "command",
        action: request.action,
        argv: redact(request.argv.join(" ")),
        cwd: request.cwd,
        network: request.allowNetwork ?? false,
        exit_code: result.code,
        ms: Date.now() - started,
        output: redact(result.output),
      });
      return result;
    },
  };
}

export function auditedFiles(inner: ProjectFiles, record: Recorder): ProjectFiles {
  return {
    ...inner,
    edit(root, path, oldText, newText, allowed) {
      try {
        const result = inner.edit(root, path, oldText, newText, allowed);
        record({ type: "edit", path, result });
        return result;
      } catch (error) {
        record({ type: "edit", path, error: (error as Error).message });
        throw error;
      }
    },
  };
}
