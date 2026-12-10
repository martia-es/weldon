// Reports model calls and task changes by wrapping their ports, so their users stay unaware.
import type { Task } from "../../domain/task/task.ts";
import type { ModelProvider } from "../models/language-model.ts";
import type { TaskRepository } from "../tasks/task-repository.ts";
import type { Telemetry } from "./telemetry.ts";

export function observedProvider(provider: ModelProvider, telemetry: Telemetry): ModelProvider {
  return {
    contextWindow: provider.contextWindow,
    async *stream(request) {
      const end = telemetry.start("model", "model", request.messages);
      let ended = false;
      try {
        for await (const event of provider.stream(request)) {
          if (event.type === "done") {
            const { message } = event;
            const { input, cacheRead, cacheWrite, output, cost } = message.usage;
            ended = true;
            end({
              failed: message.stopReason === "error",
              usage: {
                provider: message.provider,
                model: message.model,
                inputTokens: input + cacheRead + cacheWrite,
                outputTokens: output,
                cost: cost.total,
                stopReason: message.stopReason,
              },
              output: message.errorMessage ?? message.content,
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

/** What changed between two versions of a task, in the words of the workflow. */
function changes(before: Task, after: Task): string[] {
  const was = before.meta;
  const now = after.meta;
  const found: string[] = [];
  if (was.status !== now.status) found.push(`${was.status} → ${now.status}`);
  if (!was.blocked !== !now.blocked) found.push(now.blocked ? "blocked" : "unblocked");
  for (const approval of now.approvals.slice(was.approvals.length)) found.push(`${approval.kind} approved`);
  for (const commit of now.commits.slice(was.commits.length)) found.push(`commit ${commit.slice(0, 8)}`);
  return found;
}

export function observedRegistry(registry: TaskRepository, telemetry: Telemetry): TaskRepository {
  const report = (task: Task, change: string) =>
    telemetry.start(
      "task",
      `task ${change}`,
    )({
      data: {
        "weldon.task.id": task.meta.id,
        "weldon.task.type": task.meta.type,
        "weldon.task.status": task.meta.status,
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
      for (const change of changes(before, task)) report(task, change);
    },
  };
}
