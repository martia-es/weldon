# 08 · Telemetry: what Weldon reports and with which names

Status: implemented in the port and both adapters, except where marked "pending". The default backend is `memtrace`.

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

Spans are `task …` (workflow events), `check <name>`, and the tool span of `bash`.

| Fact | Where | Attributes |
| --- | --- | --- |
| Task | every span | `weldon.task.id`, `.type`, `.status`, `weldon.session.id` |
| Transition done | `task <from> → <to>` | `weldon.transition.from`, `.to` |
| Transition refused | `task transition refused` (failed) | `weldon.transition.from`, `.to`, `.unmet[]` (gates that failed). Only for the agent's `request_transition`; refusals in the menus are pending |
| Approval | `task <kind> approved`, `task result rejected` | `weldon.approval.kind`, `.decision`, `.by`, `.revision`; `.reason` is content |
| Check | `check <name>` | `weldon.check.name`, `.command`, `process.exit.code` |
| Sandbox | tool span `bash` | `weldon.sandbox.kind` (`local`, `container`), `.network` (`none`, `setup`, `all`), `.network_allowed` (for that command), `.denied` (the user refused to run it unisolated) |
| Change | `task change` (failed if out of scope) | `weldon.change.files[]`, `.in_scope`, `.outside[]` |
| Delivery | `task delivery` | `weldon.delivery.mode`, `.published`, `vcs.ref.head.name`, `vcs.change.id` |
| Commit | `task commit <hash>` | `vcs.ref.head.revision` |
| Cost | model spans | `weldon.cost_usd` |

Sandbox life cycle: when a task's container is created, started again, stopped or kept running because it holds uncommitted work, Weldon sends a `task` step named `sandbox created|started|stopped|kept` with `weldon.sandbox.event`, `container.name` (the stable identity, one per task), `weldon.task.id` and, on creation, `container.id`, `container.image.name` and `weldon.sandbox.cached`. Every `bash` step run inside a container also carries `container.name`, so a backend can list the sandboxes and what ran in each.

Not reported yet: who made a transition (`actor`), whether the commits were imported from the container, and a container removed with `weldon sandbox` (that command runs outside a session, so a backend sees the sandbox go quiet instead of a delete).

Free text (reasons for rejecting or cancelling, command lines) is content: it follows `capture_content` and is masked like the rest.

## What MemTrace can draw with this

- Board of tasks with the timeline of transitions and which gates blocked them.
- Chain of custody: approval, then commits (`in_scope`), then delivery, all tied to a revision.
- Sandbox panel: commands, network policy, denials.

## Open questions

- The container name travels through `workspace.sandboxName`, set by the isolation adapter; `container.id` is only sent on creation.
- Should a transition be its own span, or an attribute set when the task span closes? Today `observedRegistry` reports task changes.
