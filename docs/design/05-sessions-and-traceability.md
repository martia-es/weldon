# Design 05: sessions and traceability

Status: **Agreed** (2026-12-07).

## Sessions

`~/.weldon/sessions/<project>/<session-id>.jsonl`, one line per entry, appended as it happens. Each entry has `id`, `parentId`, `timestamp`, and `type`. Linear at first; `parentId` allows branching later.

A session works on at most one task. The task file lists its session IDs.

Transcripts stay local and are not versioned, because they may contain secrets.

## Changes

`git_commit` adds trailers and records the hash in the task:

```
Weldon-Task: T-0001
Weldon-Session: 7f3a9c
```

It commits only files changed during the session. Files already modified when the session started are shown to the human, not attributed or committed automatically. The session records what it leaves uncommitted, so after resuming it can still commit those files, unless their content has changed since.

## Verifications

Stored in the task file, so they are versioned:

```yaml
verifications:
  - { check: test, command: npm test, exit_code: 0, revision: a1b2c3d, at: 2026-12-07T10:00:00Z }
```

Checks require no uncommitted changes outside `.weldon/`. A new commit makes earlier results and result approvals stale.

## Navigation

`commit → Weldon-Task trailer → task → requirements`.

## Telemetry

Optional export of OpenTelemetry traces (OTLP, any backend), through the `Telemetry` port. Off unless the user's own configuration enables it; content is excluded unless allowed there too. It is for observing the harness: task files and Git remain the record.

## Limits

- If a transcript is missing, the link remains and is reported as unavailable.
- Edits made by the human during a session in the same files cannot be told apart.
