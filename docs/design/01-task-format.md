# Design 01: task format and states

Status: **Agreed** (2026-12-07).

## Location

```
.weldon/
  tasks/T-0001.md          # one file per task
  tasks/archive/T-0000.md  # Done tasks, moved here
```

Task files are the source of truth and are versioned. The board is derived from them. Any index is local, regenerable, and not versioned.

## Example

```markdown
---
id: T-0001
title: Password recovery by email
type: feature            # feature | fix | maintenance | investigation
status: definition       # backlog | definition | todo | in_progress | verify | done
blocked: null            # or { reason, unblock_when }
requirements: [R-0003]   # maintenance work uses the Rationale section instead
sessions: []
commits: []
verifications: []        # see design 05
approvals: []            # { kind: definition | result, by, at, revision }
created: 2026-12-07
---

## Problem
## Expected outcome
## Scope
## Out of scope
## Acceptance criteria
- [ ] AC1: An expired link is rejected.
## Files
- src/auth/
## Open questions
- [x] Does SMS count? → No.
## Verification plan
## Decisions
## History
- 2026-12-07 backlog → definition
```

## States

These states and allowed transitions are defined in code; `methodology.md` cannot add or rearrange them. It can configure known conditions for entering existing states, including overrides by task type. Unknown state or condition names in gates are rejected. See [the implementation overview](../harness.md#9-methodology-states-and-conditions) for the current lifecycle, including cancellation and reopening.

| From | To |
| --- | --- |
| backlog | definition |
| definition | todo |
| todo | in_progress, definition |
| in_progress | verify, definition |
| verify | done, in_progress |

Only the transition engine changes `status`, `approvals`, and `History`.

## Agreed choices

1. Blocked is a flag over the current state, not a column of its own in the data. The board still shows a Blocked column.
2. A scope change returns the task to `definition` and invalidates its definition approval.
3. IDs are sequential. This can collide across Git branches; acceptable for the single-user first release.

## Deferred

Format of requirements and goals.
