# Weldon: technical reference of the harness

Describes what the code does from commit `6b6bbc9`, plus the investigation scope and resume fixes. It does not cover telemetry. Where this document and the code differ, the code prevails. The [design](design) documents record the agreed decisions.

## Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Startup and wiring](#3-startup-and-wiring)
4. [Agent loop](#4-agent-loop)
5. [Model provider](#5-model-provider)
6. [Context and compaction](#6-context-and-compaction)
7. [Tools](#7-tools)
8. [Tasks](#8-tasks)
9. [Methodology, states and conditions](#9-methodology-states-and-conditions)
10. [Human decisions and verification](#10-human-decisions-and-verification)
11. [Memory and persistence](#11-memory-and-persistence)
12. [Security and isolation](#12-security-and-isolation)
13. [Git, worktrees and delivery](#13-git-worktrees-and-delivery)
14. [Terminal interface](#14-terminal-interface)
15. [Configuration](#15-configuration)
16. [Tests and evals](#16-tests-and-evals)
17. [Known limits](#17-known-limits)
18. [How to extend it](#18-how-to-extend-it)

---

## 1. Overview

A **harness** is the program around the model: it prepares the context, offers tools, executes what the model asks for and sets limits. The model proposes; the harness decides what runs.

Weldon's central idea: **no code is written without a definition approved by a human**. This does not rely on the prompt alone; the code enforces it too (which tools are offered, which transitions are accepted and where a command may write).

```mermaid
flowchart LR
  U[Human] --> CLI[Terminal: REPL and menus]
  CLI --> LOOP[Agent loop]
  CLI --> FLOW[Human decision flow]
  LOOP <--> MODEL[Model via pi-ai]
  LOOP --> TOOLS[Tools]
  TOOLS --> DOMAIN[Tasks and transitions]
  FLOW --> DOMAIN
  TOOLS --> MACHINE[Files, Git, sandbox]
```

Stack: TypeScript run directly by Node (`--experimental-strip-types`, Node >= 22.19). Runtime dependencies: `@earendil-works/pi-ai`, `@clack/prompts`, `ink`, `react` and `yaml`.

## 2. Architecture

Ports and adapters: dependencies point inwards.

| Folder | Holds | May depend on |
|---|---|---|
| `src/domain/` | Tasks, methodology and transitions. No disk or network | Nothing outside it |
| `src/ports/` | Interfaces the application needs from outside | `domain` |
| `src/application/` | Use cases. `agent/` holds the loop, session, prompt, compaction and tools | `domain`, `ports` |
| `src/adapters/in/` | The terminal (REPL, commands, UI). `src/main.ts` builds and wires everything | Everything |
| `src/adapters/out/` | Disk, Git, sandbox and model | `domain`, `ports`, `application` |

`test/architecture.test.ts` fails if the core imports adapters, `node:fs`, `node:os`, `node:child_process`, `node:readline` or `@clack`, or imports anything but types from `pi-ai`.

### Ports

| Port | Purpose | Implementation |
|---|---|---|
| `ModelProvider`, `ActiveModel` | Talk to the model and change it | `out/model/pi-ai.ts` |
| `CommandRunner` | Run untrusted commands | `out/sandbox/runner.ts` |
| `Repository` | Git operations | `out/git/repository.ts` |
| `ProjectFiles` | Read, list, search and edit | `out/files/project-files.ts` |
| `TaskRegistry` | Store tasks | `out/storage/task-files.ts` |
| `SessionStore` | Store the conversation | `out/storage/session-files.ts` |
| `Isolation`, `Worktrees` | One worktree per task | `out/git/worktree.ts` |
| `FlowUI`, `Prompter` | Ask the human | `in/cli/ui/` |
| `UserSettings`, `ProjectSetup`, `ModelCatalog` | `setup` and `init` wizards | `out/storage/`, `out/model/` |

### The `Workspace` object

It is what the loop and the tools receive (`application/workflow/workspace.ts`):

| Field | Meaning |
|---|---|
| `root` | Working folder. Switches to the task's worktree while it is being built |
| `registry`, `methodology` | Tasks and rules |
| `runner`, `repository`, `files` | Access to the machine |
| `sessionId`, `activeTaskId` | Current conversation and its task (at most one) |
| `turn`, `asked` | Stop the model from answering its own questions |
| `baseline` | Files already modified at the start; never committed |
| `confirm`, `worktrees` | Optional: ask the human, isolation |

## 3. Startup and wiring

| Command | What it does |
|---|---|
| `weldon` | Starts a conversation in the current folder |
| `weldon --resume [id]` | Continues a past conversation |
| `weldon init` | Creates `.weldon/methodology.md` |
| `weldon setup` | Model, API key and personal methodology |
| `weldon --version`, `-v` | Version |

Order in `src/main.ts`:

1. In an interactive terminal, with no `WELDON_MODEL` and no `~/.weldon/config.yaml`, runs `setup` and exits.
2. Loads the model (`activeModel()`).
3. Picks the session id: a new one (8 characters of a UUID) or the `--resume` one.
4. Builds the `Workspace`: local machine, task registry, methodology and `baseline`.
5. Opens the JSONL session. With `--resume`, recovers the last open task linked to that session.
6. If `delivery` is not `none` and there is at least one commit, enables isolation with worktrees.
7. Defines `FlowDeps` (how to run a turn and the checks) and enters the REPL.

## 4. Agent loop

`application/agent/loop.ts`, function `runTurn(input, options)`. A **turn** is one message from you and everything the agent does until it hands control back. A **step** is one model call.

```mermaid
flowchart TD
  A[Add the user message] --> B[Build system prompt and tools]
  B --> C{Context >= 70 %?}
  C -- yes --> D[Compact]
  C -- no --> E[Call the model, streaming]
  D --> E
  E --> F{stopReason}
  F -- error --> X[Store and throw]
  F -- aborted --> Y[Store and exit]
  F -- other --> G{Any toolCall?}
  G -- no --> Z[End of turn]
  G -- yes --> H[Execute in order and store results]
  H --> I{Steps left and not cancelled?}
  I -- yes --> B
  I -- no --> Z
```

Rules:

- **At most 20 steps** (`max_steps` in the methodology). When they run out it writes `[Step limit reached]` and asks whether to continue.
- The system prompt and tools are **recomputed on every step**: a state change applies to the next call.
- Tools run **one at a time**.
- Permission is checked twice: when offering the tool and when running it (`runTool`).
- A tool error does not break the loop: it goes back to the model with `isError: true`.
- Truncated response (`stopReason: "length"`): nothing runs and the model is asked to repeat.
- Cancellation: each pending call gets `Cancelled by the user`, so every call has a result.
- Failed or aborted replies are stored on disk but not sent back to the model.
- The loop **does not interpret results** or decide whether the task is finished. It exits when the model replies without asking for tools.

Outputs for the interface: `onText(delta)` and `onTool(name, output, isError)`. `instructions` replaces the base prompt (used by the evals).

## 5. Model provider

Contract (`ports/model.ts`):

```ts
interface ModelProvider {
  contextWindow?: number;
  stream(request: { system: string; messages: Message[]; tools: Tool[]; signal: AbortSignal }): AsyncIterable<ModelEvent>;
}
type ModelEvent = { type: "text"; delta: string } | { type: "done"; message: AssistantMessage };
```

`adapters/out/model/pi-ai.ts` is the only module that imports `pi-ai` at runtime. It maps `text_delta` to `text`, and both `done` and `error` to `done` (the error travels in `stopReason` and `errorMessage`). Tool calls arrive as `toolCall` blocks inside the final message.

- A model is named `<provider>/<id>`. `WELDON_MODEL` takes precedence over `config.yaml`.
- `~/.weldon/.env` is loaded at startup; variables already set take precedence.
- Your own servers (Ollama, vLLM) use the OpenAI-compatible API. Defaults: `context_window` 32,000 and `max_tokens` 4,096.
- `/model` changes the model during the session; without credentials, the current one is kept.
- The model **must support tool calling**.

## 6. Context and compaction

### What the model receives

| Part | Content |
|---|---|
| `system` | Instructions, methodology, project notes and active task |
| `messages` | `session.context()` |
| `tools` | The `spec` of each tool allowed in the current state |

### System prompt

`application/agent/prompt.ts`, in this order:

1. `INSTRUCTIONS`: the `<communication>`, `<definition>`, `<workflow>` and `<implementation>` blocks.
2. `<methodology>`: the Markdown body of the methodology, if any.
3. `<project_instructions>`: `AGENTS.md` or, if missing or empty, `CLAUDE.md`. At most 20,000 characters.
4. `<task>`: the state in words and the full task file, or `There is no active task.`

The task is reread from disk on every step, so its decisions survive compaction.

### `[Weldon]` messages

The harness tells the model about things it cannot see (menus and commands) through user messages starting with `[Weldon]` (`notice()` in `session.ts`).

### Compaction

`application/agent/compact.ts`:

1. Does nothing if the provider does not declare `contextWindow`.
2. Estimates tokens as characters / 4 (messages, system prompt and tools).
3. Acts from **70 %** of the window.
4. Keeps recent messages up to **25 %** of the window. The latest exchange is kept even if it exceeds that, and a result is never separated from its call.
5. Turns the older part into text (arguments up to 500 characters, results up to 2,000), cut to `window × 2` characters.
6. Asks the same model for the summary, without tools, including the previous summary.
7. Stores a `compaction { summary, from }` entry.

From then on, `context()` returns the summary and the messages from `from`, without their `thinking` blocks. If the summary fails, everything is sent and it is retried later.

## 7. Tools

### Anatomy

```ts
interface Tool {
  spec: ToolSpec;                                    // what the model sees
  allowedIn(status: Status | undefined): boolean;    // when it is offered
  execute(call: ToolCall): string | Promise<string>; // what it does
}
```

### What `spec` is

It is the tool's **description card**: the only thing sent to the model. The model uses it to decide when to call the tool and with which arguments. The `spec(name, description, properties)` function in `tools/tool.ts` builds a JSON Schema:

```json
{
  "name": "edit_file",
  "description": "Replace old_text, which must appear once, with new_text. An empty old_text creates a new file.",
  "parameters": {
    "type": "object",
    "properties": {
      "path": { "type": "string" },
      "old_text": { "type": "string" },
      "new_text": { "type": "string" }
    },
    "required": ["path", "old_text", "new_text"],
    "additionalProperties": false
  }
}
```

- All properties are required by default (`read_file` only requires `path`).
- The description works as part of the prompt: changing it changes the behavior.
- The schema guides the model, but the loop does not validate against it: each `execute` checks its own arguments.

### Catalogue (16)

`status` is `undefined` without an active task or when the task is blocked.

| Tool | Arguments | Available | Effect |
|---|---|---|---|
| `read_file` | `path`, `offset?`, `limit?` | Always | Reads whole lines, up to 50,000 characters per page |
| `list_files` | — | Always | Up to 500 paths |
| `search` | `pattern` | Always | `git grep -E`, up to 50 matches |
| `create_task` | `title`, `type` | Always | Creates it in `backlog`; activates it if the session is free |
| `list_tasks` | — | Always | Includes closed ones |
| `request_transition` | `to` | Always | Changes the state if the conditions are met |
| `unblock_task` | `id` | Always | Unblocks |
| `cancel_task` | `id`, `reason` | Always | Asks the human to confirm |
| `reopen_task` | `id`, `reason` | Always | Returns it to `definition` |
| `block_task` | `reason`, `unblock_when` | Open task, not in `backlog` | Blocks the active task |
| `update_task` | `section`, `content` | `definition`, `in_progress`, `verify` | Replaces a section |
| `ask_question` | `question`, `options` (2-4) | `definition` | Records a doubt |
| `answer_question` | `number`, `answer` | `definition` | Records your answer |
| `edit_file` | `path`, `old_text`, `new_text` | `in_progress` | Edits or creates |
| `bash` | `command` | `in_progress` | Sandboxed command |
| `git_commit` | `message` | `in_progress` | Commit linked to the task |

Checks inside the tools:

- `update_task`: outside `definition` it only accepts `Decisions`, `Deliverable` and ticking criteria; if the definition hash changes, it is rejected.
- An `investigation` with an empty `Files` list cannot change any file, and its `bash` runs with the project read-only.
- `answer_question`: rejected in the same turn the question was asked.
- `request_transition`: with worktrees, the model cannot move a task from `todo` to `in_progress`.
- Approving **is not a tool**: the model has no way to call it.

## 8. Tasks

One Markdown file per task: `.weldon/tasks/T-0001.md`. `done` and `cancelled` tasks go to `archive/`. Writes are atomic (temporary file and rename).

### Frontmatter

| Field | Content |
|---|---|
| `id`, `title`, `created` | Identification. Ids are sequential |
| `type` | `feature`, `fix`, `maintenance`, `investigation` |
| `status` | `backlog`, `definition`, `todo`, `in_progress`, `verify`, `done`, `cancelled` |
| `blocked` | `null` or `{ reason, unblock_when }` (a flag, not a state) |
| `sessions`, `commits` | Traceability |
| `verifications` | `{ check, command, exit_code, revision, at }` |
| `approvals` | `{ kind, by, at, revision, invalidated? }` |
| `requirements` | Reserved |
| `branch`, `base`, `pr`, `reopened` | Delivery and reopenings |

### Sections

`Problem`, `Expected outcome`, `Scope`, `Out of scope`, `Acceptance criteria`, `Files`, `Verification plan`, `Open questions`, `Decisions`, `History`. `update_task` can also write `Rationale` and `Deliverable`.

Formats the code parses:

| Section | Format |
|---|---|
| `Acceptance criteria` | `- [ ] criterion` |
| `Files` | `- path` (folders end in `/`) |
| `Open questions` | `- [ ] question`, options as `  - option: …`, answered `- [x] question → answer` |
| `Decisions` | `Assumed: …` lines are shown before approval |

### Definition hash

SHA-256 cut to 12 characters over the title, type, `Problem`, `Expected outcome`, `Scope`, `Out of scope`, `Acceptance criteria` and `Verification plan`, plus `Open questions` and `Files` when they have content. Ticking criteria does not change it. The definition approval is bound to this hash.

## 9. Methodology, states and conditions

```mermaid
stateDiagram-v2
  [*] --> backlog
  backlog --> definition
  definition --> todo
  todo --> in_progress
  todo --> definition
  in_progress --> verify
  in_progress --> definition
  verify --> done
  verify --> in_progress
  done --> definition: reopen
  cancelled --> definition: reopen
```

Any open task can be cancelled. A blocked task cannot move.

### Methodology file

The project one is used (`.weldon/methodology.md`), otherwise the personal one (`~/.weldon/methodology.md`), otherwise the default. **They are not merged.** It is loaded once, at startup. Unknown names of a state, condition, `delivery` or `network` are errors.

| Key | Content |
|---|---|
| `gates` | Conditions to enter each state (required) |
| `types` | Conditions specific to a task type |
| `checks` | Verification commands |
| `delivery` | `pr` (default), `local`, `none` |
| `setup` | Command that prepares a new worktree |
| `network` | `none`, `setup` (default), `all` |
| `max_steps` | Steps per turn before asking to continue (20) |
| Markdown body | Guidance for the model |

### Default conditions

| To enter | `feature`, `fix`, `maintenance` | `investigation` |
|---|---|---|
| `todo` | `problem`, `expected_outcome`, `scope`, `acceptance_criteria`, `files`, `verification_plan`, `approval:definition` | Same, without `files` |
| `verify` | `commits` | `deliverable` |
| `done` | `criteria_checked`, `checks_passed`, `approval:result` | `criteria_checked`, `approval:result` |

### Transition rules (`domain/workflow/transitions.ts`)

- **All** unmet conditions are returned.
- Going back requires no conditions.
- Moving from `todo` to `in_progress` evaluates the `todo` conditions again.
- Returning to `definition` invalidates every approval.
- A definition with open questions cannot be approved (not configurable).
- `checks_passed` requires the latest result of each command, on the current commit, to be 0.
- `approval:result` is bound to the current commit.
- Reopening unticks the criteria; if the task was delivered, it requires new commits and a new branch.

## 10. Human decisions and verification

`application/workflow/flow.ts`. After each turn, `advance()` looks at the state and offers the decision that is due. None of this is reachable by the model.

| State | Menu |
|---|---|
| `definition` with doubts | One menu per question, with the suggested options or a free answer |
| `definition` complete | Summary (criteria, files and assumptions): approve and build, change, or see everything |
| `todo` | Build now or later |
| `verify` | Runs the checks, then accept, reject or decide later |

**Build**: creates the worktree, moves to `in_progress` and sends a `[Weldon]` message to the agent.

**Verify** (`application/workflow/verify.ts`):

1. Checks run only if the `done` conditions include `checks_passed`.
2. There must be no uncommitted changes (except `.weldon/`).
3. Runs each check (10 minutes at most) and stores the result bound to the commit.
4. If any fails, offers to send the task back to the agent with the output.
5. If they pass, shows the diff (up to 300 lines, with the full one a menu option away) and the criteria.
6. **Accept** ticks every criterion, records the approval, moves to `done` and delivers.
7. **Reject** returns it to `in_progress` with the reason in `History`.

## 11. Memory and persistence

There is no long-term memory module and no search over past conversations.

| What | Where | Written by |
|---|---|---|
| Conversation | `~/.weldon/sessions/<project-path>/<id>.jsonl` | `Session` |
| Tasks | `<project>/.weldon/tasks/` | Task registry |
| Project conventions | `AGENTS.md` / `CLAUDE.md` | You, or a task that lists them |
| Working guidance | Body of `methodology.md` | `init`, `setup` or you |
| Configuration and keys | `~/.weldon/config.yaml`, `~/.weldon/.env` | `setup` |

Each JSONL line has `type` (`message`, `compaction` or `pending`), `id`, `parentId` and `timestamp`. Lines are only appended, never rewritten. The folder is created with `0700` permissions and the files with `0600`.

Resuming reloads the messages and the latest summary. `turn` and `asked` live in memory and start from scratch. `baseline` is rebuilt: files still exactly as the session left them (`pending` entries) remain its own work (`application/baseline.ts`).

## 12. Security and isolation

### Layers

1. Tools filtered by state.
2. Approvals only from the human interface.
3. The `Files` list: enforced by `edit_file` and checked by `git_commit` (which catches what `bash` changes).
4. Paths: nothing outside the project, not even through symlinks; `.env*` files are not read, and `.git` and `.weldon` are not written.
5. Operating system sandbox.

### Sandbox (macOS, `sandbox-exec`)

| Resource | Rule |
|---|---|
| Writes | Only the project, temporary folders, `/dev`, `~/.npm`, `~/.cache` |
| `.weldon/`, `~/.weldon/` | Read-only |
| `.git/` | Read-only, except when committing |
| `~/.weldon/.env` | Not even readable |
| `.env`, `.env.*`, `~/.aws`, `~/.config/gh`, `~/.netrc`, `~/.git-credentials` | Contents not readable |
| `~/.ssh`, `~/.gnupg` | Contents not readable, except when committing |
| Network | Localhost only, unless allowed |
| Other | Blocks AppleEvents, `lsopen` and `launchctl` |

Without a sandbox (for example on Linux), every execution asks for confirmation.

Execution: variables with `KEY`, `TOKEN`, `SECRET`, `PASSWORD` or `CREDENTIAL` in their name are not passed to commands; the default timeout is 2 minutes; the last 30,000 characters of output are kept; the whole process group is killed on exit.

### Network

| `network` | Who has access |
|---|---|
| `none` | Nobody |
| `setup` | The `setup` command, while the task has no commits |
| `all` | Every command, check and commit hook |

This applies to commands, not to model calls.

## 13. Git, worktrees and delivery

### Commit (`application/git/commit.ts`)

1. Takes the modified files, excluding `.weldon` and `.env*`.
2. Excludes those in `baseline`.
3. If any is outside `Files`, the whole commit is rejected.
4. Adds `Weldon-Task` and `Weldon-Session` to the message.
5. Runs the commit in the sandbox, because hooks are project code.
6. Records the hash in the task.

### Worktrees

With `delivery` set to `pr` or `local`:

- Folder: `../<project>.worktrees/<id>`.
- Branch: `weldon/<id>-<title>`, with an `-rN` suffix if reopened.
- If there is a `setup`, it runs when the worktree is created, and what it leaves behind does not count as the task's work. That list is kept in Git's folder for the worktree (`weldon-setup.json`), so it survives a restart.
- On cancel or delivery the worktree is removed if it has no pending changes. The branch stays.

### Delivery

`local` (or `pr` without a remote) leaves the branch for you to merge. `pr` runs `git push --no-verify` and `gh pr create`.

The PR description (`application/git/pull-request-description.ts`) only includes the problem, outcome, scope, answered questions, assumptions, criteria and check names. It redacts known keys, secret patterns, local paths and code blocks, and neutralizes mentions.

## 14. Terminal interface

The conversation is plain scrolling text. The input box and the board are Ink views (`ui/ink/`) mounted only while waiting for you; menus use `@clack/prompts`. Without a terminal, everything is plain lines.

- `repl.ts`: shows the next step and the status line (task, model, tokens, cost), reads your input and runs a command or a turn.
- The model's text is streamed; the steps are summarized and expanded with `Ctrl+O` or `/details`.
- `Esc` or `Ctrl+C` cancels the running reply; with nothing running, `Ctrl+C` exits.
- Diffs are colored, and `/task` shows what the task still needs.

| Command | Effect |
|---|---|
| `/approve` | Brings back the decision menu |
| `/reject <reason>` | Sends the result back |
| `/task <id>` | Opens a task |
| `/block <reason>`, `/unblock [id]` | Blocking |
| `/cancel <reason>`, `/reopen <id>` | Lifecycle |
| `/board` | Navigable board: arrows, enter to open a task, `a` approve, `w` work on it |
| `/done` | Lists closed tasks |
| `/model [name]` | Changes the model |
| `/details`, `/help`, `/quit` | Utilities |

Each command is defined once in `commands/slash.ts`; the menu and the help are built from it.

## 15. Configuration

```yaml
# ~/.weldon/config.yaml
model: local/my-model
providers:
  local:
    base_url: http://localhost:11434/v1
    api_key_env: LOCAL_API_KEY   # optional
    context_window: 32000
    max_tokens: 4096
```

```markdown
---
delivery: local
setup: npm ci
network: setup
checks:
  test: npm test
gates:
  todo: [problem, expected_outcome, scope, acceptance_criteria, files, verification_plan, approval:definition]
  verify: [commits]
  done: [criteria_checked, checks_passed, approval:result]
---
Write acceptance criteria that can be observed.
```

### Fixed limits

| Limit | Value |
|---|---|
| Steps per turn | 20 by default (`max_steps`) |
| Project notes | 20,000 characters |
| `read_file` page | 50,000 characters |
| `list_files` / `search` | 500 / 50 |
| Compaction: trigger / kept | 70 % / 25 % |
| Timeout for commands / checks and setup | 2 / 10 minutes |
| Command output | 30,000 characters |
| Diff in the review | 300 lines |

## 16. Tests and evals

```bash
npm test
npm run typecheck
npm run eval -- --split train --max-cost 2
npm run eval:stats
npm run eval:optimize -- --max-cost 5
```

The **evals** (`evals/`) run the real agent on temporary projects with a scripted user and measure:

| Metric | What it checks |
|---|---|
| `doubts` | Asks when there is ambiguity and not when the request is clear |
| `criteria` | What was asked works |
| `noExtras` | Does not touch what nobody asked for |

`eval:optimize` uses GEPA to propose variants of `INSTRUCTIONS`. Details in [evals/README.md](../evals/README.md).

## 17. Known limits

Observed by reading the code; not reproduced with tests.

- Outside investigations, an empty `Files` list **does not restrict** (only possible if the methodology drops the `files` condition).
- Without a sandbox, an investigation's `bash` can still write after you confirm; the commit is rejected.
- The approval barriers are methodology conditions: a hand-edited file that removes `approval:*` disables them (`init` does not allow removing them).
- The `answer_question` guard does not survive a restart either.
- The cost shown does not include summary calls or failed replies.
- The token estimate is rough.
- The sandbox only blocks reading the usual credential files, and localhost services remain reachable.
- No Linux sandbox and no MCP tools.

Differences with the design documents:

- The table in `design/03` does not include `list_files`, `list_tasks` or the block, cancel and reopen tools.
- `design/04` describes `tool_call`, `usage` and `error` events; the port only has `text` and `done`.
- `design/06`: the status line is not visible while the agent works, and there is no `/new`.

## 18. How to extend it

**New tool**

1. Create the `Tool` object (`spec`, `allowedIn`, `execute`) in `application/agent/tools/`.
2. Add it to `READ_TOOLS`, `TASK_TOOLS` or `IMPLEMENTATION_TOOLS`.
3. If it needs something external, define the port first and then the adapter.
4. Optional: its activity label in `ui/render.ts`.

**New condition**: add it to `CONDITIONS` (`methodology.ts`) and to `unmet()` (`transitions.ts`).

**New command**: one entry in `COMMANDS` (`commands/slash.ts`).

**Another model provider**: implement `ModelProvider` and wire it in `main.ts`.
