// Reports model calls and task changes by wrapping their ports, so their users stay unaware.
import type { Task } from "../../domain/task/task.ts";
import type { ModelProvider } from "../../ports/language-model.ts";
import type { TaskRepository } from "../../ports/task-repository.ts";
import { type Attributes, attr, type Telemetry } from "../../ports/telemetry.ts";

type Block = {
  type?: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  arguments?: unknown;
};

/**
 * The model's reply as one GenAI `output message` (role + parts), the shape every backend reads.
 * The provider's own blocks have no role and name their text differently, so a backend would show an empty reply.
 */
export function genAiOutput(content: unknown, finishReason: string) {
  const blocks = (
    Array.isArray(content) ? content : [{ type: "text", text: String(content ?? "") }]
  ) as Block[];
  const parts = blocks.flatMap((block): Record<string, unknown>[] => {
    if (block.type === "text") return [{ type: "text", content: block.text ?? "" }];
    if (block.type === "thinking") return [{ type: "reasoning", content: block.thinking ?? "" }];
    if (block.type === "toolCall")
      return [{ type: "tool_call", id: block.id, name: block.name, arguments: block.arguments }];
    return [];
  });
  return [{ role: "assistant", parts, finish_reason: finishReason }];
}

export function observedProvider(provider: ModelProvider, telemetry: Telemetry): ModelProvider {
  return {
    contextWindow: provider.contextWindow,
    async *stream(request) {
      const end = telemetry.start("model", "model", { [attr.inputMessages]: request.messages });
      let ended = false;
      try {
        for await (const event of provider.stream(request)) {
          if (event.type === "done") {
            const { message } = event;
            const { input, cacheRead, cacheWrite, output, cost } = message.usage;
            ended = true;
            end({
              failed: message.stopReason === "error",
              attributes: {
                [attr.operation]: "chat",
                [attr.provider]: message.provider,
                [attr.model]: message.model,
                [attr.inputTokens]: input + cacheRead + cacheWrite,
                [attr.outputTokens]: output,
                [attr.totalTokens]: input + cacheRead + cacheWrite + output,
                [attr.finishReasons]: [message.stopReason],
                [attr.costUsd]: cost.total,
              },
              content: {
                [attr.outputMessages]:
                  message.errorMessage ?? genAiOutput(message.content, message.stopReason),
              },
            });
          }
          yield event;
        }
      } finally {
        if (!ended) end({ failed: true });
      }
    },
  };
}

/** What changed between two versions of a task, in the words of the workflow, with its facts. */
function changes(before: Task, after: Task): { name: string; attributes: Attributes }[] {
  const was = before.meta;
  const now = after.meta;
  const found: { name: string; attributes: Attributes }[] = [];
  if (was.status !== now.status)
    found.push({
      name: `${was.status} → ${now.status}`,
      attributes: { [attr.transitionFrom]: was.status, [attr.transitionTo]: now.status },
    });
  if (!was.blocked !== !now.blocked)
    found.push({ name: now.blocked ? "blocked" : "unblocked", attributes: {} });
  for (const approval of now.approvals.slice(was.approvals.length))
    found.push({
      name: `${approval.kind} approved`,
      attributes: {
        [attr.approvalKind]: approval.kind,
        [attr.approvalDecision]: "approved",
        [attr.approvalBy]: approval.by,
        [attr.approvalRevision]: approval.revision,
      },
    });
  for (const commit of now.commits.slice(was.commits.length))
    found.push({ name: `commit ${commit.slice(0, 8)}`, attributes: { [attr.revision]: commit } });
  return found;
}

export function observedRegistry(registry: TaskRepository, telemetry: Telemetry): TaskRepository {
  const report = (task: Task, change: string, facts: Attributes = {}) =>
    telemetry.start(
      "task",
      `task ${change}`,
    )({
      attributes: {
        ...facts,
        [attr.taskId]: task.meta.id,
        [attr.taskType]: task.meta.type,
        [attr.taskStatus]: task.meta.status,
      },
    });
  return {
    create(...args) {
      const task = registry.create(...args);
      report(task, "created");
      return task;
    },
    load: (id) => registry.load(id),
    list: (includeClosed) => registry.list(includeClosed),
    save(task) {
      const before = registry.load(task.meta.id);
      registry.save(task);
      for (const change of changes(before, task)) report(task, change.name, change.attributes);
    },
  };
}
