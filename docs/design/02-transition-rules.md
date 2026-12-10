# Design 02: transition rules

Status: **Agreed** (2026-12-07).

## Methodology file

`.weldon/methodology.md`: YAML frontmatter holds the rules the program evaluates; the Markdown body guides the model.

The workflow's states, allowed transitions, and available condition kinds are defined in code. The file selects known conditions for existing states, optionally overriding them by task type, and defines check commands; it cannot add states, transitions, or condition kinds. Unknown state or condition names in gates are rejected. The Markdown body supplies guidance, not executable workflow rules.

```markdown
---
checks:
  test: npm test          # commands defined by each project
  lint: npm run lint
gates:
  todo:   [problem, expected_outcome, scope, acceptance_criteria, files, verification_plan, approval:definition]
  verify: [commits]
  done:   [criteria_checked, checks_passed, approval:result]
types:
  investigation:
    gates:
      verify: [deliverable]
      done:   [criteria_checked, approval:result]
---
Write acceptance criteria that can be observed and tested.
```

## Conditions

| Condition | Passes when |
| --- | --- |
| `problem`, `expected_outcome`, `scope`, `verification_plan`, `deliverable` | The section exists and is not empty. |
| `acceptance_criteria` | At least one criterion is listed. |
| `files` | The task lists at least one file or folder it may change. |
| `commits` | At least one commit is linked. |
| `criteria_checked` | Every criterion is checked. |
| `checks_passed` | Every command in `checks` exited 0 on the current revision. |
| `approval:*` | The human approved the current definition or revision. |

## Behavior

- Transitions not listed in a gate (such as going back) need no conditions.
- Moving from `todo` to `in_progress` re-evaluates the `todo` gate, so a definition edited after approval cannot start.
- A definition with open questions cannot be approved. This rule is not configurable.
- The agent assumes an answer only when the code or data already shows it, or it keeps the current behavior, and writes "Assumed: ..." in Decisions; `/approve` lists these. It asks about unstated values, formats, missing fields and vague words.
- Checks run when the human types `/approve` on a task in `verify`. Accepting there confirms every acceptance criterion; `/reject <reason>` returns the task to `in_progress`.
- A blocked task cannot move. The user and the agent can block and unblock it.
- Any open task can be cancelled; it leaves the board and is archived with its reason. The agent needs the user's confirmation. A clean worktree is removed; the branch stays.
- The user and the agent can reopen a done or cancelled task. It returns to `definition` and loses its approvals. A delivered task also needs new commits, on a new branch started from the current one.
- A rejected transition returns every unmet condition.
- Only the human can grant an approval; the model has no tool for it.
- A project methodology replaces the user one (`~/.weldon/methodology.md`); no merging.

## Limit

Presence checks do not judge quality. The model reviews the content and the human decides when approving.
