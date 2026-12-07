# Weldon

Weldon is an agent harness for developing software products with a clear method, traceability, and evidence of quality.

It guides the human owner from an initial need to a verified change. The methodology is configurable; the system maintains work state and checks the conditions required to move forward.

## Project status

The first-release design is agreed in [docs/design](docs/design) (TypeScript, `pi-ai`, Ink). Implemented: task registry, transition engine, and an agent that defines tasks through conversation and implements them (sandboxed on macOS), with a temporary line interface (`npm start`). Verification runs the checks declared in the methodology, shows the diff and records the human's acceptance. Run `npm test`. Weldon will be an independent product built from scratch. Pi is used as a reference, and its `pi-ai` library provides model access.

The working name is **Weldon**, with `weldon` as the proposed command. The directory remains `Weldone Agent`, as requested. The initial search did not identify a coding agent with the same name, but does not establish trademark, domain, or package availability.

## Quickstart

Requirements: Node.js 22.19 or later, Git, and macOS for the command sandbox. Python 3.10 or later for the evals.

### Install and test

```bash
npm install
npm run typecheck
npm test              # takes a few minutes: it also validates every eval case
```

### Choose a model

Put the key and model in `~/.weldon/.env`, which Weldon loads on start and sandboxed commands cannot read:

```bash
mkdir -p ~/.weldon && touch ~/.weldon/.env && chmod 600 ~/.weldon/.env
```

```
ANTHROPIC_API_KEY=your-key
WELDON_MODEL=anthropic/claude-haiku-5-5
```

Do not export `ANTHROPIC_API_KEY` in your shell profile: other tools, such as Claude Code, read it too.

Alternatively, set them for one terminal:

```bash
read -s "ANTHROPIC_API_KEY?API key: " && export ANTHROPIC_API_KEY   # zsh; keeps the key out of history
export WELDON_MODEL=anthropic/claude-haiku-5-5
```

For a local OpenAI-compatible server (Ollama, vLLM), add it to `~/.weldon/config.yaml`:

```yaml
model: local/<model-id>
providers:
  local: { base_url: "http://localhost:11434/v1" }
```

### Run Weldon

Weldon works on the folder it is started from, which must be a Git repository with at least one commit.

```bash
WELDON="$PWD"                     # run this inside the Weldon repository
cd /path/to/your/project
node --experimental-strip-types "$WELDON/src/cli.ts"
```

To have verification run your tests, create `.weldon/methodology.md` in your project. It replaces the default methodology, so keep all the gates:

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

Add `.weldon/` to your project's `.gitignore` unless you want to version the tasks.

A full journey:

1. Describe what you need and answer the questions.
2. `/approve` approves the definition (the task moves to To Do).
3. Ask it to start. It edits, commits and moves the task to Verify.
4. `/approve` runs the checks, shows the diff and asks you to accept (Done). `/reject <reason>` sends it back.

Other commands: `/board`, `/task T-0001`, `/quit`. Ctrl+C cancels a running response.

### Evals and prompt optimization

These call the model and cost money; `--max-cost` (USD) is mandatory. See [evals/README.md](evals/README.md).

```bash
npm run eval:stats                                      # dataset coverage, free
npm run eval -- --split train --sample 50 --max-cost 0.5
npm run eval -- --case greet-empty --max-cost 0.1       # a single case

python3 -m venv evals/.venv && evals/.venv/bin/pip install -r evals/requirements.txt
evals/.venv/bin/python evals/optimize.py --max-cost 4   # GEPA
```

Results are written to `evals/results/`, which is not versioned.

## Reading order

1. [Product and scope](docs/product.md): purpose, principles, agreements, and proposed first release.
2. [Methodology and workflow](docs/workflow.md): board, definition, verification, and examples.
3. [Traceability and quality](docs/traceability.md): concepts, relationships, and history.
4. [Architecture](docs/architecture.md): technical responsibilities.

## Documentation conventions

- **Agreed** identifies decisions accepted during product definition.
- **Proposed** identifies specific recommendations awaiting approval.
- **Open** identifies decisions needed before implementing the relevant area.

This documentation describes product intent, not implemented capabilities. It is not yet an executable methodology file.
