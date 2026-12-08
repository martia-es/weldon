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
- `ask_question` and `answer_question` are available in `definition`. An answer is rejected until the user has replied after the question; this does not prove the reply answered it.
- When a task lists `Files`, `edit_file` rejects other paths and `git_commit` rejects a commit that includes them.
- An `investigation` that lists no files cannot change any: `edit_file` and `git_commit` reject them and `bash` runs with the project read-only.

## Protecting state from `bash`

With `bash`, the model could edit a task file and forge an approval. To prevent it, commands run in an OS sandbox (`sandbox-exec` on macOS) that only allows writing inside the project, temporary folders, and the npm and user caches. `.weldon/`, `~/.weldon/`, and `.git/` are read-only. `edit_file` applies the same limits to the project. Commits go through `git_commit`, which is sandboxed too because hooks run project code. Environment variables that look like credentials are not passed to commands.

Restricting writes to the project is stricter than the first agreed version (2026-12-07), to stop commands from changing shell or Git configuration in the home folder. Linux `bubblewrap` is not implemented yet.

If no sandbox is available, `bash` asks the human before each command.

## Network

Sandboxed commands have no network beyond this machine. The methodology setting `network` controls it, and the model cannot change it:

| Value | Who may use the network |
| --- | --- |
| `none` | Nobody. |
| `setup` (default) | The worktree `setup` command, until the task has commits. |
| `all` | Every command, check and commit hook. |

## Limits

- The model can change tests or scripts that the checks run. The human reviews the diff before approving the result.
- The sandbox does not restrict reads in the first release.
- It guards against mistakes and simple tampering, not a determined attacker: services on localhost remain reachable.
- Apple marks `sandbox-exec` as deprecated; it still works and may need replacing.
