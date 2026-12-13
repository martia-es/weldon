# Architecture

## Status

The first-release technical decisions are agreed in [design](design): TypeScript on Node.js, `pi-ai` for model access, and Markdown task files with YAML frontmatter. This page keeps the original proposal as background; where they differ, the design documents prevail.

The agreement is to build an independent harness. Libraries may be reused for model communication while keeping control over methodology and work records within Weldon.

## Code layout: ports and adapters

| Folder | Holds | May depend on |
| --- | --- | --- |
| `src/domain/` | Tasks, methodology and gates. | Nothing outside it. |
| `src/ports/` | Interfaces needed by the application. | `domain` |
| `src/application/` | Use cases, including approval, checks, the agent and its tools. | `domain`, `ports` |
| `src/adapters/in/` | What drives Weldon: the terminal (REPL, commands, UI). `src/main.ts` builds the adapters and wires them. | Everything |
| `src/adapters/out/` | Implementations of ports: disk, Git, sandbox and model. | `domain`, `ports`, `application` |

Follow SOLID as far as practical. A new need from outside is first a port in `src/ports/`, then an adapter. `test/architecture.test.ts` fails when a dependency points outwards.

### Environment and sandbox

The **environment** (`createEnvironment`) is what the agent can use on the user's machine. The **sandbox** is the security layer around the commands.

```text
Environment
├── runner      → commands, inside the sandbox (macOS Seatbelt; elsewhere only with the user's permission)
├── repository  → Git, through the same runner, so also inside the sandbox
└── files       → straight to disk, outside the sandbox
```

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

The format and the board are defined in [Design 01](design/01-task-format.md).

## Proposed build sequence

1. Settle the specification and decisions for the first journey, with verifiable examples.
2. Implement the task registry and transition engine with persistence before allowing code generation.
3. Add the agent to investigate and refine tasks through conversation.
4. Add implementation tools governed by task state.
5. Connect changes, verifications, and acceptance, and demonstrate the complete journey after restarting the application.

Each delivery will become tasks with acceptance criteria before implementation begins. This sequence is not yet an approved backlog.
