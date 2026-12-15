# 08 · Telemetry: what Weldon reports and with which names

Status: proposal, nothing here is implemented yet.

## Principle

The `Telemetry` port (`src/ports/telemetry.ts`) speaks only OpenTelemetry names. Each adapter (`otlp`, `memtrace`) translates them to its backend. Names come from, in this order:

1. **GenAI conventions** (`gen_ai.*`) where they already describe the fact.
2. **Other OpenTelemetry conventions** (`vcs.*`, `container.*`, `process.*`, `cicd.*`) where they fit.
3. **`weldon.*`** only for what neither covers: the workflow of a harness.

`weldon.*` is deliberately not called `harness.*`: it does not claim to be a standard. Names are chosen so they could be renamed or proposed upstream later. Facts go as attributes of existing spans before creating new spans.

The GenAI names are still changing (for instance `gen_ai.operation.name` moved to the GenAI repository, and `invoke_agent` was split into client and internal spans). The port is what absorbs that.

## 1. Covered by GenAI (already emitted unless noted)

| Fact | Name |
| --- | --- |
| Turn | span with `gen_ai.operation.name = invoke_agent` (not yet set on turns) |
| Model call | `chat`, `gen_ai.request.model`, `gen_ai.provider.name`, `gen_ai.usage.*`, `gen_ai.response.finish_reasons` |
| Tool call | `execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.call.arguments/result` (content) |
| Session | `gen_ai.conversation.id` |
| Messages | `gen_ai.input.messages`, `gen_ai.output.messages` (content) |

## 2. Other OpenTelemetry conventions (checked against the registry)

| Fact | Name | Status |
| --- | --- | --- |
| Revision of the code | `vcs.ref.head.revision` | Weldon emits `vcs.repository.ref.revision`, which the registry marks as deprecated: rename it |
| Branch | `vcs.ref.head.name` | Replaces the deprecated `vcs.repository.ref.name` |
| Pull request | `vcs.change.id` | Current |
| Container and image of the sandbox | `container.id`, `container.image.name` | Stable |
| Exit code of a command or check | `process.exit.code` | Exists; its stability was not confirmed (today `weldon.check.exit_code`) |
| Check as a pipeline task | `cicd.pipeline.task.run.id` and related | Release candidate: not adopted, a check is not a CI pipeline |

Not confirmed: the full definitions of `vcs.ref.head.*` (only their replacement of the old names) and the stability of `process.exit.code`. Look at the live registry when implementing.

## 3. Not covered: `weldon.*`

| Fact | Where | Attributes |
| --- | --- | --- |
| Task | every span (today) | `weldon.task.id`, `weldon.task.type`, `weldon.task.status`, `weldon.session.id` |
| Transition | span `task` | `weldon.transition.from`, `.to`, `.actor` (`human` or `agent`), `.unmet[]` (gates that failed) |
| Approval | span `task` | `weldon.approval.kind` (`definition`, `result`), `.decision` (`approved`, `rejected`), `.revision` |
| Check | span `check` | `weldon.check.name`, `.command`; exit code as in section 2 |
| Sandbox command | span `tool` for `run_command` | `weldon.sandbox.kind` (`os`, `container`, `none`), `.network` (`none`, `setup`, `all`), `.denied` |
| Change | span `tool` for commit | `weldon.change.files[]`, `.in_scope` (bool), `.outside[]` |
| Delivery | span `task` | `weldon.delivery.mode` (`pr`, `local`), `.imported` (bool) |
| Cost | model spans | `weldon.cost_usd` (today) |

Free text (reasons for rejecting or cancelling, command lines) is content: it follows `capture_content` and is masked like the rest.

## What MemTrace can draw with this

- Board of tasks with the timeline of transitions and which gates blocked them.
- Chain of custody: approval, then commits (`in_scope`), then delivery, all tied to a revision.
- Sandbox panel: commands, network policy, denials.

## Open questions

- Is the container id known to the telemetry layer, or does it need to travel through the workspace?
- Should a transition be its own span, or an attribute set when the task span closes? Today `observedRegistry` reports task changes.
- Rename `vcs.repository.ref.revision` to `vcs.ref.head.revision` (a one-line change in `otlp.ts` and `memtrace.ts`).
