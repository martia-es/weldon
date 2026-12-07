# Design 04: agent loop and providers

Status: **Agreed** (2026-12-07). The terminal interface is designed separately and does not use `pi-tui`.

## Language

TypeScript on Node.js.

## Providers

Model access uses `@earendil-works/pi-ai` (MIT), pinned to an exact version (1.8.0 in the local Pi checkout; requires Node >= 22.19). No adapters of our own.

It sits behind Weldon's `ModelProvider` interface so the rest of the code does not import it directly:

```ts
interface ModelProvider {
  stream(request: {
    system: string;
    messages: Message[];
    tools: ToolSpec[];
    signal: AbortSignal;
  }): AsyncIterable<ModelEvent>; // text | tool_call | usage | done | error
}
```

The model is selected in `~/.weldon/config.yaml`. Models without tool calling are not supported.

The agent loop is Weldon's own, using Pi's `agent-loop.ts` as a reference.

## Loop

1. Build context: methodology body, active task, and conversation.
2. Offer only the tools allowed in the task state.
3. Stream the response.
4. For each tool call: check permission again, execute, record, return the result.
5. Repeat until there are no tool calls, the user cancels, or the step limit is reached.

Tool calls run one at a time. A state change takes effect on the next call.

- Tool calls from a truncated response are not executed; the model is asked to repeat them.
- Every tool call gets a result, including "cancelled", so the conversation stays valid.

## Context

The task file is reloaded on every turn, so decisions survive compaction. When the conversation nears the model limit, older messages are summarized; the full transcript stays on disk.
