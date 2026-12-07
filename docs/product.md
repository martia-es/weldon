# Product and scope

## Problem

Generating code is not enough to develop a product rigorously. Developers need to understand the need, decide what to build, control scope, and demonstrate that the result meets expectations. The context behind these decisions is often scattered across conversations, tasks, and commits.

## Agreed purpose

Weldon helps the user follow a methodology that can be modified and extended. It maintains a board stored in files, supports work definition, and preserves relationships between requirements, tasks, sessions, and code.

The human user is always accountable. This accountability is distinct from the participation of the agent or model executing actions.

## Agreements

- An independent product built from scratch, separate from Pi and Claude Code.
- Methodology defined in a file at user or project level. `.methodology.md` is a provisional name.
- A board with Backlog, Definition, To Do, In Progress, Blocked, Verify, and Done.
- Implementation cannot start until a task is sufficiently defined. Weldon asks questions and updates the definition with the necessary answers.
- A configurable Definition of Ready to prepare work and Definition of Done to assess completion.
- Relationships between goals, requirements, tasks, sessions, changes, and verifications.
- Explicit, lightweight requirements for product work; technical rationale for maintenance, refactoring, and other internal work.
- Default skills complemented by executable checks and review.
- Automatic record keeping where possible, with human involvement focused on meaningful decisions.

## Proposed first release

A local terminal application for one user and one Git repository, initially supporting one model provider. Work files must be readable and suitable for version control. The provider, language, and libraries have not been selected.

It must cover a complete journey: capture a need, define a task through conversation, confirm the definition, implement within a linked session, verify, and accept the result. Users must be able to exit and reopen the application without losing persisted work state.

The proposal starts with traceability by task, session, and change/commit. Navigation by code line will follow once the evidence foundation is established.

## Proposed success criteria

1. An ambiguous request stays in Definition and generates useful questions.
2. Answers update the task and its history; the confirmed definition can be retrieved.
3. An insufficiently prepared task cannot start implementation through Weldon's tools.
4. Work is linked to its sessions, changes, and verification results.
5. A failed mandatory check prevents task completion.
6. Reopening preserves persisted state, relationships, and decisions without relying on conversational memory.
7. The user can navigate from a change to the need that motivated it.

## Design risks

A sufficient definition enables the next step without resolving everything upfront. Technical uncertainty may require an investigation defined by its question and deliverable.

Approvals should not become confirmations of every action. Specific rules for approval, scope changes, and exceptions must be settled before implementing the methodology engine.
