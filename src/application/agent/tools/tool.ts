import type { ToolSpec } from "../../../ports/model.ts";
import type { Status, Task } from "../../../domain/task/task.ts";
import type { Workspace } from "../../workspace.ts";

export interface ToolCall {
  workspace: Workspace;
  task: Task | undefined;
  args: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface Tool {
  spec: ToolSpec;
  /** `status` is undefined without an active task or when it is blocked. */
  allowedIn(status: Status | undefined): boolean;
  execute(call: ToolCall): string | Promise<string>;
}

export const string = { type: "string" } as const;

export const spec = (name: string, description: string, properties: Record<string, object>): ToolSpec => ({
  name,
  description,
  parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
});

export const always = () => true;

export function text(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value) throw new Error(`Argument "${key}" must be a non-empty string`);
  return value;
}
