# How Weldon works

Weldon's main idea is simple: **you ask for something, the agent prepares a definition, you approve it, the agent works, and you review the result.** Along the way, you can answer questions, leave tasks for later, block them, reject the result, or reopen them.

This guide describes the default workflow. Your methodology can change some of its conditions. Telemetry is outside the scope of this guide.

```mermaid
flowchart TD
    A[Ask Weldon for something] --> B[Investigate and prepare a task]
    B --> C{Any questions?}
    C -- Yes --> D[Answer the questions]
    D --> E[Review the definition]
    C -- No --> E
    E --> F{What do you decide?}
    F -- Change it --> B
    F -- Approve --> G{Build now?}
    G -- Later --> H[Task waits in todo]
    G -- Now --> I[Work and make commits]
    H --> I
    I --> J[Run checks and show changes]
    J --> K{What do you decide?}
    K -- Reject --> I
    K -- Later --> L[Wait for review]
    K -- Accept --> M[Finish and deliver]
```

## 1. Start a conversation

Run `weldon` inside a project. If this is your first time and no model is configured, Weldon opens the initial setup to choose a model and credentials.

Then you can talk to it normally:

> Add validation to the registration form.

Before changing code, Weldon can **read files, search, and explore the project** to understand your request. The model decides what to inspect; the harness—the program around the model—controls which tools it can use at each point.

You can also ask for an investigation:

> Investigate why registration fails and explain the possible causes.

An investigation can end with findings or another deliverable, without changing files.

## 2. Prepare the task

When there is work to organize, Weldon creates a task. It has an ID such as `T-0001` and a type:

| Type | Purpose |
|---|---|
| `feature` | Add functionality. |
| `fix` | Correct a problem. |
| `maintenance` | Perform maintenance or make internal changes. |
| `investigation` | Investigate and deliver findings. |

A task starts in `backlog`, then moves to `definition`, where Weldon specifies the problem and how you will know it has been solved.

The definition covers the problem, expected outcome, what is in and out of scope, acceptance criteria, and a verification plan. For code changes, the default methodology also requires a list of files the agent may change.

### If there are questions

Weldon can ask questions with suggested options or let you provide a free-form answer. For example:

> If the email address already exists, should the form show a specific message or a generic one?

It can also record assumptions and show them before approval. Open questions must be answered before the definition can be approved.

### When the definition is ready

You see a summary and can:

1. **Approve it and build.**
2. **Ask for changes** to the definition.
3. **See the full task** before deciding.

You approve through the interface; approval is not a tool the model can call itself. With the default methodology, definition approval is required before building.

## 3. Build now or leave it for later

Once approved, the task enters `todo`. You can start it immediately or leave it for later.

When you decide to build, it moves to `in_progress`. The agent can now edit files, run commands, and make commits, subject to the task's restrictions.

When isolation is enabled, Weldon creates a **worktree**: a separate working directory with its own branch. The task is developed apart from your main working directory. Depending on your configuration, Weldon can also run a setup command such as `npm ci`.

During implementation:

- `edit_file` is restricted to the files defined for the task.
- Commands run in a sandbox when one is available.
- When committing, Weldon checks the changed files and rejects the commit if any are outside the allowed list.
- Changes you already had when the session started are treated as the baseline and excluded from Weldon's commit.

The file list is enforced by the editing tool and checked at commit time. It does not mean that `bash` itself can only write to those individual files. Investigations with no authorized files have additional restrictions.

## 4. Review the result

When the work is ready, the task moves to `verify`. Under the default methodology, a code task needs at least one commit to reach this state; an investigation needs a deliverable.

Weldon can run configured checks, such as tests. If they fail, the task can be sent back to the agent with the output. If they pass, Weldon shows the acceptance criteria and the **diff**—the changes made.

You have three choices:

- **Accept:** the criteria are checked, your approval is recorded, and the task moves to `done`.
- **Reject:** explain what is wrong, and the task returns to `in_progress` for corrections.
- **Decide later:** the task remains pending review.

Result approval is associated with the specific code revision reviewed.

## 5. What happens after acceptance?

That depends on the methodology's `delivery` setting:

| Setting | Result |
|---|---|
| `pr` | The default. If there is a remote, Weldon pushes the branch and creates a pull request using `gh`. |
| `local` | Leaves the branch for you to integrate. |
| `none` | Disables the worktree-based delivery flow. |

If `pr` is configured but there is no remote, Weldon leaves the local branch, as with `local`. When a task is delivered or cancelled, its worktree is removed if it has no pending changes; the branch remains.

## 6. Pause, change direction, or resume

A task does not have to go through the whole flow in one sitting:

- **Block it:** record why it cannot continue and what must happen to unblock it. A blocked task cannot change state.
- **Unblock it:** once the obstacle is resolved, the task can continue.
- **Cancel it:** any open task can be cancelled.
- **Return to definition:** if the intended work changes, the task can return to `definition`. Previous approvals are invalidated.
- **Reopen it:** a completed or cancelled task can return to definition. If it was already delivered, it requires new commits and a new branch.

You can also leave and resume a conversation with `weldon --resume [id]`. Weldon stores conversations and tasks on disk; when you resume, it recovers the history and the last open task linked to that session.

## 7. Useful commands

You do not need to memorize all the commands. These are the main ones for navigating your work:

| Command | Use it to... |
|---|---|
| `/task <id>` | Open a task and see what it still needs. |
| `/board` | View and navigate the task board. |
| `/approve` | Bring back the relevant decision menu. |
| `/reject <reason>` | Send a result back with feedback. |
| `/block <reason>` / `/unblock [id]` | Block or unblock a task. |
| `/cancel <reason>` / `/reopen <id>` | Cancel or reopen a task. |
| `/done` | List closed tasks. |
| `/model [name]` | Change the model during the session. |
| `/details` | Expand the details of what the agent has been doing. |
| `/help` / `/quit` | Get help or exit. |

While the agent is working, you can cancel the response with `Esc` or `Ctrl+C`.

## 8. Configure the workflow

You can adjust the conditions for moving between states, but you cannot define new states in the methodology file.

Weldon looks for a project methodology first, then a personal methodology, and finally uses the default. **It uses one; it does not merge them.** The methodology is loaded at startup.

You can configure:

- **Transition conditions:** what a task needs to enter `todo`, `verify`, or `done`, with different rules by task type.
- **Checks:** for example, run `npm test` before acceptance.
- **Delivery:** a pull request, a local branch, or no automatic delivery.
- **Worktree setup:** for example, install dependencies.
- **Network access for commands:** `none`, only during `setup`, or `all`.
- **Working guidance:** instructions provided to the model.

Approval barriers depend on the methodology. The default configuration requires approvals, but manually removing the approval conditions from the methodology disables those barriers.

## 9. What the model sees and remembers

At each step, the model receives the general instructions, the methodology, project instructions from `AGENTS.md` or `CLAUDE.md`, the active task, and the available conversation history.

If the conversation becomes too long, Weldon summarizes the older part and keeps the recent part. The task is reread from disk on each step, so its definition and decisions do not depend solely on the summary.

Conversations are stored in your personal Weldon directory, and tasks in the project's `.weldon/tasks/` directory. There is no long-term memory module or search across past conversations.

## 10. Practical limits

The harness places limits on the agent, but there are some caveats:

- The described operating-system sandbox is for **macOS**. Without a sandbox, such as on Linux, command execution asks for confirmation.
- Network access for **commands** depends on the methodology; model calls are separate.
- The sandbox protects common credential locations, but that does not guarantee that every possible secret is protected.
- The default limit is **20 model steps per turn**. If the agent reaches it, Weldon asks whether to continue.
- The agent does not currently have MCP tools.

The usual experience is: **ask for something → clarify and approve what it means → let the agent work → review the checks and changes → accept or request corrections.** The other options let you control when the task advances, what it may change, and how it is delivered.
