# Weldon: Agent = Model + Harness

> *The model reasons. The harness governs everything else.*

```mermaid
flowchart LR
    Input(["Prompt, /commands, .weldon/"]) --> Context

    subgraph HARNESS["WELDON HARNESS (src/main.ts)"]
        direction LR

        subgraph Left["Input & Capabilities"]
            direction TB
            Context["<b>Context Assembly</b><br/>Curate what the model sees:<br/>methodology, active task,<br/>compacted history<br/><i>application/agent/prompt.ts<br/>compact.ts · session.ts</i>"]
            Tools["<b>Tool Access & Sandbox</b><br/>Tools filtered by task state.<br/>Sandboxed shell: no creds,<br/>no external network<br/><i>application/agent/tools/<br/>adapters/out/sandbox/</i>"]
            Tools -.-> Context
        end

        LLM(("<b>LLM</b><br/>Reasons & proposes<br/>tool calls<br/><i>adapters/out/model/pi-ai.ts</i>"))

        subgraph Right["Guardrails & Routing"]
            direction TB
            Validation["<b>Output Validation & Gates</b><br/>Allowed files, state gates,<br/>rejects truncated tool calls<br/><i>domain/workflow/transitions.ts<br/>application/agent/loop.ts</i>"]
            Routing["<b>Action Routing & Flow</b><br/>Human-in-the-loop decisions,<br/>isolated worktrees, checks, PR<br/><i>application/workflow/flow.ts<br/>verify.ts · application/git/</i>"]
            Validation --> Routing
        end

        Obs["<b>Observability</b> — Every turn, tool call & task transition inspectable<br/><i>application/runtime/telemetry.ts · adapters/out/telemetry/memtrace.ts · adapters/out/storage/</i>"]

        Context --> LLM
        Tools --> LLM
        LLM --> Validation

        Obs -.-> Context
        Obs -.-> Tools
        Obs -.-> LLM
        Obs -.-> Validation
        Obs -.-> Routing
    end

    Routing --> Execute(["Execute (worktree + commit)"])
    Routing --> Review(["Review (checks + diff)"])
    Routing --> Deliver(["Deliver (push + PR)"])
```
