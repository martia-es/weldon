# Code map

Where to look to follow what happens, and how things are named.

## A message from the user

| Step | File | Function |
| --- | --- | --- |
| 1. Start the program | `src/main.ts` | `main` → `startConversation` |
| 2. Read a line | `src/adapters/in/cli/conversation.ts` | `repl` |
| 3. If it starts with `/` | `src/adapters/in/cli/user-commands/slash-commands.ts` | `runCommand` |
| 4. Otherwise, send it to the agent | `conversation.ts` | `sendToAgent` → `runAndShowTurn` |
| 5. Agent loop | `src/application/agent/agent-loop.ts` | `runTurn` → `runAgentLoop` |
| 6. Ask the model | `loop.ts` | `requestReply` |
| 7. Run what it asks | `loop.ts`, `agent/tools/` | `runToolCall` → `runTool` |
| 8. Ask the user to decide | `src/application/workflow/task-decisions.ts` | `offerNextDecisions` |

## Naming rules

- Functions start with a verb: `saveSummary`, `offerFix`, `createWorktree`.
- Booleans read as a question: `isDefinitionReadyToApprove`, `isAllowedIn`, `canSwitchTask`.
- No abbreviations and no figurative words: `preexistingChanges`, not `baseline`.
- Callbacks start with `on`: `onText`, `onToolResult`.
- Names saved to disk (task fields, session entries) and tool names the model sees do not change.
- A function that does several things is split into steps, with the public one first.
