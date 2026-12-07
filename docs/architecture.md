# Proposed architecture and open decisions

## Status

This architecture is a proposal for review. No language, SDK, provider, framework, data format, or package layout has been selected.

The agreement is to build an independent harness. Libraries may be reused for model communication while keeping control over methodology and work records within Weldon.

## Proposed responsibilities

| Component | Responsibility |
| --- | --- |
| Terminal interface | Conversation, board, questions, and presentation of decisions and evidence. |
| Methodology engine | Resolve the applicable methodology, assess readiness, and control transitions. |
| Work registry | Persist goals, requirements, tasks, decisions, and their relationships. |
| Agent runtime | Prepare context, query the model, process streaming, execute tools, and cancel execution. |
| Session and evidence registry | Link activity, code revisions, verifications, and confirmations to work. |
| Git integration | Identify revisions and changes for navigation and traceability. |

These are logical responsibilities; they do not imply independent services or a monorepo.

## Proposed action control

The model proposes an action. Before executing it, the harness checks the task and methodology to decide whether the action fits the current state. A prompt instruction alone is insufficient to enforce the implementation gate.

All modification paths must be addressed, including shell commands and external tools. Hiding an editing tool does not prevent writing files through a command. This boundary must be designed before implementation tools are connected.

The engine must return understandable reasons when an action or transition is not permitted, so the agent can investigate, ask questions, or present the blocker to the user.

## Proposed persistence

Readable files suitable for version control for methodology and project work. Keep explicit state separate from conversational context. Preserve enough history to reconstruct decisions and relationships.

It is not yet decided whether the board will be an editable source of truth, a view derived from tasks, or a combination. Markdown with metadata, JSON, YAML, and other formats remain undecided. The tables in these documents do not establish a final schema.

## Decisions required before implementation

1. Language, runtime, and initial model access: official SDK or library; initial provider and authentication.
2. Methodology and task format and location, user/project precedence, and validation of applicable rules.
3. Methodology boundaries: what Markdown expresses and which structured conditions the program evaluates.
4. Board representation, persistence that survives interruptions, and concurrent manual editing.
5. Task/session identity, associating changes before commit, and behavior in repositories with other people's work.
6. Actual control of tools by state, commands, MCP, and human decisions.
7. Initial quality checks and correspondence between evidence and the verified revision.
8. Transcript retention and privacy; local data versus versioned files.

## Proposed build sequence

1. Settle the specification and decisions for the first journey, with verifiable examples.
2. Implement the task registry and transition engine with persistence before allowing code generation.
3. Add the agent to investigate and refine tasks through conversation.
4. Add implementation tools governed by task state.
5. Connect changes, verifications, and acceptance, and demonstrate the complete journey after restarting the application.

Each delivery will become tasks with acceptance criteria before implementation begins. This sequence is not yet an approved backlog.
