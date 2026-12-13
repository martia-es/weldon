import type { Status, Task } from "../../../domain/task/task.ts";
import type { ToolDefinition } from "../../../ports/language-model.ts";
import type { Workspace } from "../../workflow/workspace.ts";

export interface ToolCall {
  workspace: Workspace;
  task: Task | undefined;
  args: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface Tool {
  definition: ToolDefinition;
  /** `status` is undefined without an active task or when it is blocked. */
  isAllowedIn(status: Status | undefined): boolean;
  execute(call: ToolCall): string | Promise<string>;
}

export const stringType = { type: "string" } as const;

export const defineTool = (
  name: string,
  description: string,
  properties: Record<string, object>,
): ToolDefinition => ({
  name,
  description,
  parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
});

export const alwaysAllowed = () => true;

export function requiredString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value) throw new Error(`Argument "${key}" must be a non-empty string`);
  return value;
}
