# Design 03: tools and permissions

Status: **Agreed** (2026-12-07).

## Tools by state

A session has at most one active task. The harness checks every tool call against its state.

| Tool | No task, backlog, todo, done | definition | in_progress | verify |
| --- | --- | --- | --- | --- |
| `read_file`, `search` | yes | yes | yes | yes |
| `create_task` | yes | yes | yes | yes |
| `update_task` (body only) | no | yes | notes and criteria checks | notes and criteria checks |
| `request_transition` | yes | yes | yes | yes |
| `edit_file`, `bash`, `git_commit` | no | no | yes | no |
| MCP tools | read-only | read-only | all | read-only |

- In `verify`, the harness runs the methodology `checks`, not the model.
- MCP tools count as writing unless the user marks them read-only in configuration.
- Blocked tasks get read-only tools.
- A blocked call returns the reason to the model.

## Protecting state from `bash`

With `bash`, the model could edit a task file and forge an approval. To prevent it, commands run in an OS sandbox (`sandbox-exec` on macOS, `bubblewrap` on Linux) where `.weldon/`, `~/.weldon/`, and `.git/` are read-only. `edit_file` rejects the same paths. Commits go through `git_commit`.

If no sandbox is available, `bash` asks the human before each command.

## Limits

- The model can change tests or scripts that the checks run. The human reviews the diff before approving the result.
- The sandbox does not restrict network access or reads in the first release.
- Apple marks `sandbox-exec` as deprecated; it still works and may need replacing.
