# Weldon

Weldon is an agent harness for developing software products with a clear method, traceability, and evidence of quality.

It guides the human owner from an initial need to a verified change. The methodology configures checks and conditions within a fixed workflow; the system maintains work state and checks the conditions required to move forward.

## Project status

Early version: one full journey works, from a need to an accepted change. Weldon is an independent product written in TypeScript; Pi is used as a reference, and its `pi-ai` library provides model access.

**Implemented**

- Guided configuration (`weldon setup`) and project initialization (`weldon init`).
- Tasks as Markdown files, moving through Backlog, Definition, To Do, In Progress, Verify and Done, with configurable gates.
- A definition conversation that records open questions; a task with unanswered questions cannot be approved.
- Code changes only in In Progress, limited to the files listed in the task, with commands sandboxed on macOS.
- Commits linked to their task and session.
- Blocking, cancelling and reopening tasks, by you or by the agent (it asks before cancelling).
- Resuming past conversations.
- Project conventions read from `AGENTS.md`, or else `CLAUDE.md`.
- Changing the model during a conversation with `/model`, and tokens and estimated cost in the status line.
- Context compaction: when a conversation nears the model limit, older messages are summarized. The full transcript stays on disk.
- Optional OpenTelemetry traces.
- Verification that runs the project's checks, shows the diff and records your acceptance.
- Evals (491 cases in Spanish and English) and a GEPA prompt optimizer.

**Not implemented yet**

- Goals and requirements as records of their own.
- MCP tools, and a sandbox for Linux (there, each command asks for confirmation).

**Known limits**

- Sandboxed commands can still reach services on this machine, so a local proxy would give them internet access.
- The optimizer has only been tested against a fake model; the current prompt was tuned by hand.

The working name is **Weldon**, with `weldon` as the proposed command. The directory remains `Weldone Agent`, as requested. The initial search did not identify a coding agent with the same name, but does not establish trademark, domain, or package availability.

## Quickstart

Requirements: Node.js 22.19 or later, Git, and macOS for the command sandbox. Python 3.10 or later for the evals.

### Install and test

```bash
npm install
npm run typecheck
npm test              # takes a few minutes: it also validates every eval case
```

### Configure and run

```bash
npm link              # run inside the Weldon repository; adds the `weldon` command
weldon setup          # model, API key and, optionally, a personal methodology
cd /path/to/your/project
weldon init           # methodology and checks for this project
weldon
weldon --resume [id]  # pick a past conversation of this folder and continue it
```

The first `weldon` run starts the setup by itself if there is no configuration.

### Pre-commit hook

To run `npm run typecheck` and `npm test` before each commit, install the hook once from the repository root:

```bash
sh scripts/install-hooks.sh
```

This writes `.git/hooks/pre-commit`. If either check fails, the commit is cancelled.

`weldon init` writes `.weldon/methodology.md` from the default methodology, your personal one (`~/.weldon/methodology.md`) or your answers to a few questions. It suggests the checks found in `package.json` and offers to add `.weldon/` to `.gitignore`.

Weldon works on the folder it is started from, which must be a Git repository with at least one commit.

A full journey:

1. Describe what you need. Questions appear as menus with suggested answers.
2. When the definition is ready, choose **Approve and build**. The agent edits, commits and moves the task to Verify.
3. Weldon runs the checks, shows the diff and asks you to **Accept** (Done) or **Reject** with a reason.

Type `/` to pick a command from a menu. If you dismiss a menu (Esc), `/approve` brings it back. Other commands: `/block <reason>`, `/unblock [id]`, `/cancel <reason>`, `/reopen <id>`, `/help`, `/board` (move with the arrows, Enter opens a task), `/done`, `/task T-0001`, `/quit`. Esc or Ctrl+C cancels a running response. The agent's intermediate steps are collapsed; Ctrl+O or `/details` expands them. Weldon also shows a `Next:` line saying what it expects from you.

### Worktrees and delivery

Each task is built on its own branch (`weldon/<id>-<title>`), starting from your current branch, in `../<project>.worktrees/<id>`. Your uncommitted work is left alone. Set it in the methodology (`weldon init` asks):

```yaml
delivery: pr      # push and open a PR with `gh` on accept; "local" keeps the branch; "none" builds in place
setup: npm ci     # optional, prepares each new worktree
network: setup    # none | setup | all
sandbox: local    # local | container (see below)
cache: true       # container only: reuse the setup between tasks with the same dependencies
```

Sandboxed commands have no network beyond this machine (localhost works). With `network: setup`, the default, only the `setup` command may use it, until the task has commits; `all` lets every command, check and commit hook use it; `none` blocks it everywhere. The agent cannot change this setting.

#### Container per task (`sandbox: container`)

Instead of the OS sandbox, each task gets a container (Docker or Podman, whichever is running) with a copy of the last commit, never a mounted folder. Commands, edits, checks and commits happen inside; your model keys and files stay out. The container has no network except for the `setup` command (or always, with `network: all`). The environment comes from `Dockerfile.weldon` in the project, or from a default image with Node, Git and Bash.

When you accept, the commits are brought out and checked here: if they touch files outside the task, nothing is imported. The container is stopped and kept for inspection (`podman exec -it <name> bash`; the name is shown on delivery). Audit files are written outside the container, in `~/.weldon/audit/<project>/<task>/`: `commands.jsonl`, `changes.bundle`, `environment.json` and `files.txt`.

The `setup` runs once per set of dependencies: its result is saved as an image (keyed by the project, the environment, the `setup` command and the dependency files such as `package-lock.json`), and later tasks start from it. Set `cache: false` if your `setup` also builds code that changes between tasks.

Inspect and clear what Weldon keeps with `weldon sandbox`: `list`, `shell T-0001` (a shell inside; not recorded), `log T-0001` (what was run and edited), `export T-0001` (the whole filesystem as a tar file, which can be large), `rm T-0001`, and `prune` (stopped containers and cached setups; add `--yes` to remove).

Limits: before a task is approved only project files are read on this machine (commands, edits and commits exist only while building, and run in the container); the task files stay in this project, not in the container; and `Dockerfile.weldon` is built with the project as context, so add a `.dockerignore` if it copies files. Needs `delivery: pr` or `local`.

The pull request description summarizes what was asked, what was decided, the acceptance criteria and the checks that passed. Secrets and local paths are filtered by pattern, which can miss some: review it before sharing.

After accepting, the worktree is removed; the branch stays. If publishing fails, or there is uncommitted work, the worktree is kept. The push skips Git hooks, which could run code outside the sandbox.

### Manual configuration

Weldon uses two files in `~/.weldon/`:

| File | Content |
| --- | --- |
| `.env` | API keys. Loaded on start; sandboxed commands cannot read it. |
| `config.yaml` | Model, custom servers and telemetry. No secrets. |

```bash
mkdir -p ~/.weldon && touch ~/.weldon/.env && chmod 600 ~/.weldon/.env
```

`~/.weldon/.env`:

```
ANTHROPIC_API_KEY=your-key
```

`~/.weldon/config.yaml`:

```yaml
model: anthropic/claude-haiku-5-5
```

The `WELDON_MODEL` variable overrides the model for a single run:

```bash
WELDON_MODEL=anthropic/claude-sonnet-5-5 npm run eval -- --case greet-empty --max-cost 0.1
```

Do not export `ANTHROPIC_API_KEY` in your shell profile: other tools, such as Claude Code, read it too.

For a local OpenAI-compatible server (Ollama, vLLM), declare it in `config.yaml`. If it needs a key, set `api_key_env` to the name of the variable that holds it in `.env`:

```yaml
model: local/<model-id>
providers:
  local: { base_url: "http://localhost:11434/v1" }
```

### Traces (optional)

Off by default. Weldon reports through a port with two adapters, chosen by `backend`: `memtrace` (default) uses the MemTrace SDK; `otlp` sends OpenTelemetry traces (OTLP over HTTP) to any backend that accepts them. Add this to `~/.weldon/config.yaml`:

```yaml
telemetry:
  enabled: true
  endpoint: http://localhost:8080/api/v1/ingest  # default for memtrace; otlp: http://localhost:4318, /v1/traces is added
  api_key_env: MY_BACKEND_KEY      # MEMTRACE_API_KEY by default for memtrace; optional for otlp
  backend: memtrace                # memtrace (default) | otlp
  capture_content: false           # default; true also sends messages, code and outputs
```

and the key, if any, to `~/.weldon/.env`. For other authentication headers use `OTEL_EXPORTER_OTLP_HEADERS` there. A project cannot turn this on or change where data goes.

For [MemTrace](https://github.com/martia-es/memtrace) just enable it and put `MEMTRACE_API_KEY`, the API key of your experiment, in `~/.weldon/.env`. For any other OTLP backend use `backend: otlp`.

Each message you send is a trace with its model calls (tokens and estimated cost) and tools. Checks and task changes are reported too. Everything carries the session and task IDs, and the commit of the folder Weldon started in.

Messages, code, tool arguments, outputs and error texts are sent only if you set `capture_content: true`. Weldon masks secrets it recognizes, which can miss some.

A methodology file replaces the default one, so keep all the gates:

States and allowed transitions are defined in code, not in the methodology file. The file can select known conditions for those states, including overrides by task type, and define check commands; it cannot add states, transitions, or new condition kinds. Unknown state and condition names are rejected. See [states and conditions](docs/harness.md#9-methodology-states-and-conditions).

```markdown
---
checks:
  test: npm test
gates:
  todo: [problem, expected_outcome, scope, acceptance_criteria, files, verification_plan, approval:definition]
  verify: [commits]
  done: [criteria_checked, checks_passed, approval:result]
types:
  investigation:
    gates:
      todo: [problem, expected_outcome, scope, acceptance_criteria, verification_plan, approval:definition]
      verify: [deliverable]
      done: [criteria_checked, approval:result]
---
Write acceptance criteria that can be observed and tested.
```

### Evals and prompt optimization

These call the model and cost money; `--max-cost` (USD) is mandatory. See [evals/README.md](evals/README.md).

```bash
npm run eval:stats                                      # dataset coverage, free
npm run eval -- --split train --sample 50 --max-cost 0.5
npm run eval -- --case greet-empty --max-cost 0.1       # a single case

python3 -m venv evals/.venv && evals/.venv/bin/pip install -r evals/requirements.txt
npm run eval:optimize -- --max-cost 4            # GEPA
```

Results are written to `evals/results/`, which is not versioned.

## Repository layout

| Path | Content |
| --- | --- |
| `src/domain/task/` | Task format. |
| `src/domain/workflow/` | Gates and state changes. |
| `src/ports/` | Interfaces for tasks, sessions, model, files, Git, process execution and the user. |
| `src/application/` | Approval flow, commits, checks, and the setup and init wizards. |
| `src/application/agent/agent-loop.ts` | Agent loop and instructions. |
| `src/application/agent/tools/` | Tools offered to the model, by task state. |
| `src/adapters/out/storage/` | Tasks, sessions and methodology on disk. |
| `src/adapters/out/model/` | Model access with pi-ai. |
| `src/adapters/out/telemetry/` | Optional OpenTelemetry traces. |
| `src/adapters/out/` | Git, sandbox and file access. |
| `src/adapters/in/cli/main.ts` | Entry point: subcommands and wiring. |
| `src/adapters/in/cli/conversation.ts` | Line interface loop. |
| `src/adapters/in/cli/conversation-guide.ts` | Help and next-step texts. |
| `src/adapters/in/cli/user-commands/` | The `/` commands used during a conversation. |
| `src/adapters/in/cli/resume-session.ts` | Selects a session when starting with `--resume`. |
| `src/adapters/in/cli/ui/` | Terminal input and output. |
| `evals/` | Dataset, runner and optimizer. |
| `test/` | Tests. |

## Reading order

1. [Product and scope](docs/product.md): purpose, principles, agreements, and proposed first release.
2. [Methodology and workflow](docs/workflow.md): board, definition, verification, and examples.
3. [Traceability and quality](docs/traceability.md): concepts, relationships, and history.
4. [Architecture](docs/architecture.md): technical responsibilities.
5. Design decisions: [task format](docs/design/01-task-format.md), [transition rules](docs/design/02-transition-rules.md), [tools and permissions](docs/design/03-tools-and-permissions.md), [agent loop and providers](docs/design/04-agent-loop-and-providers.md), [sessions and traceability](docs/design/05-sessions-and-traceability.md), [terminal interface](docs/design/06-terminal-interface.md).

## Documentation conventions

- **Agreed** identifies decisions accepted during product definition.
- **Proposed** identifies specific recommendations awaiting approval.
- **Open** identifies decisions needed before implementing the relevant area.

The product, workflow and traceability documents describe intent, which goes further than what is implemented. See [Project status](#project-status).
