# Design 06: terminal interface

Status: **Agreed** (2026-12-07).

Built with Ink. One view at a time; the input box and status line are always visible.

## Chat (default)

```
 you    I need password recovery
 weldon Created T-0001. How should the user recover it: email or SMS?

 ──────────────────────────────────────────────────
 > _
 T-0001 · definition · claude/sonnet · 12k tokens
```

## Board (`/board`)

```
 BACKLOG (3)   DEFINITION (1)  TODO (2)  IN PROGRESS (1)  VERIFY (0)  BLOCKED (1)
 T-0007        T-0001          T-0003    T-0002                       T-0004
 T-0008                        T-0005
 ↑↓←→ move · enter open · esc back                           /done to list Done
```

On narrow terminals the board becomes a list grouped by state.

## Task (`/task T-0001`)

```
 T-0001 Password recovery by email                      definition
 ✔ problem  ✔ expected outcome  ✔ scope  ✘ acceptance criteria
 ...task body...
 a approve · w work on it · esc back
```

## Approval

```
 Approve definition of T-0001?
 3 acceptance criteria · verification plan: integration tests
 [y] approve   [n] reject with comment   [v] view full task
```

Approvals are answered only by keyboard input from the human.

## Commands

`/new`, `/board`, `/task <id>`, `/done`, `/model`, `/quit`. `esc` cancels the running response.
