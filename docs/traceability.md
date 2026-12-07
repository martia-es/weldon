# Traceability and quality

## Agreed concepts

| Concept | Meaning |
| --- | --- |
| Product goal | The outcome the product is working toward. |
| Requirement | A need or expected behavior. |
| Task | A unit of work moving through the board. |
| Session | A context for agent interaction and execution. |
| Change | A specific product modification that can be linked to Git. |
| Verification | Evidence of assessing a result. |

Elements have stable identifiers and explicit relationships. A requirement can produce several tasks, and a task may need several sessions. A product task may cover several requirements. Internal work records a technical rationale when a functional requirement does not apply.

## Accountability and participation

The human is accountable. The proposal also records which agent/model participated, what actions it performed, and who confirmed a definition or accepted a result. Agent participation does not replace human accountability.

## Proposed evidence

Record the request's origin, relevant answers, decisions, transitions, sessions, changes, and verifications. Preserve when each event occurred and its relationship to the corresponding work.

Git remains the reference for exact code history. Before a commit, capturing and delimiting changes must be addressed explicitly: a diff of the whole directory does not prove that every change belongs to one session.

Do not attribute human changes or changes from other sessions to an agent based on timing alone. Distinguish recorded links from inferences, and disclose missing evidence.

## Proposed evolution

Preserve versions of requirements and definitions. An execution and its verifications must reference the definition and code actually assessed. Later changes may require another review; previous evidence remains part of history.

The proposed first release links tasks, sessions, and changes/commits. Line attribution and tracking through refactorings are deferred to a later stage. A link between a requirement and a commit does not prove that every line in that commit has that origin.

## Proposed quality controls

Combine default skills with executable checks and review. Record the command or procedure, result, code revision, and criterion supported by the evidence. A command that was not run must appear as pending, never as passed.

The model may interpret evidence and propose decisions. The system checks structured conditions it can evaluate; decisions requiring judgment remain visible to the human.

## Memory and state

The board and persisted records preserve explicit work state. Agent memory helps retrieve useful context. Compaction, a model change, or conversation loss must not erase approved decisions or turn an incomplete task into Done.

Open decisions include transcript location and retention, handling credentials and sensitive data, which records are versioned, and reconstructing links when a session is unavailable.
