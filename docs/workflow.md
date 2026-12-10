# Methodology and workflow

## Process foundation

The agreement is to use Kanban as a reference for states and transition policies, and draw on Scrum for backlog refinement and the Definition of Done. Full Scrum has not been adopted; sprints and Scrum's roles and events are not required.

The Definition of Ready is a complementary practice, not an official Scrum element. Weldon's columns and human confirmations are product decisions.

References consulted:

- [Official Scrum Guide, November 2020](https://scrumguides.org/scrum-guide.html).
- [Scrum.org: Definition of Ready as a complementary practice](https://www.scrum.org/resources/blog/yds-what-definition-ready-scrum).
- [Kanban Guide, May 2025](https://kanbanguides.org/the-kanban-guide/2025.5/pdf/kanban-guide.v2025.5.en.pdf).

## Agreed workflow

The implemented workflow has fixed states and allowed transitions. A `methodology.md` file can configure known conditions for existing states, with overrides by task type, and define check commands; it cannot add states, transitions, or condition kinds. Unknown state or condition names in gates are rejected. The proposed policies below describe product intent; see [the implementation overview](harness.md#9-methodology-states-and-conditions) for current behavior.

**Backlog → Definition → To Do → In Progress → Verify → Done**

| State | Meaning and condition for moving forward |
| --- | --- |
| Backlog | Potential work, which may be incomplete. Moves to Definition when a decision is made to clarify it. |
| Definition | Weldon examines context and asks outstanding questions. Moves to To Do when the Definition of Ready is met and the human confirms the definition. |
| To Do | Sufficiently defined work, ready to start when capacity is available. |
| In Progress | Work is performed and sessions and changes are linked. Moves to Verify when the result is ready for assessment. |
| Verify | Acceptance criteria and the Definition of Done are checked. Failure returns it to In Progress; passing and human acceptance move it to Done. |
| Done | A verified and accepted result. |

Blocked is a flag over the current state, available after Backlog and before a task is closed. It records the reason and the condition for unblocking. A blocked task cannot transition; unblocking leaves it in the same state, and transition criteria still apply.

## Proposed Definition of Ready

The methodology establishes conditions by task type. For implementation work, the proposed baseline is:

- An understandable problem and expected outcome.
- Explicit scope and relevant exclusions.
- Verifiable acceptance criteria.
- Constraints, dependencies, and uncertainties affecting the work identified and addressed.
- A planned way to verify the result.
- Human confirmation of the definition.

Weldon first investigates available facts and asks about outstanding decisions. It can read the product and prepare documents during Definition; it cannot start implementation.

No mechanism for bypassing an insufficient definition has been agreed.

## Proposed Definition of Done

The methodology defines shared quality checks; each task adds its own acceptance criteria. The proposed baseline requires those criteria to be met, mandatory checks to pass, required review to be completed, traceability to be recorded, and human acceptance.

The specific checks, their applicability, and required evidence remain open. A skill guides the agent; it does not by itself prove a criterion has been met.

## Example journey: password recovery

1. The user requests password recovery; Weldon captures the need in Backlog.
2. In Definition, it examines existing authentication and asks about outstanding decisions.
3. For this example, the user chooses email recovery, a link valid for thirty minutes and usable once, a response that does not reveal whether the account exists, and delivery of both the interface and recovery email.
4. Weldon proposes criteria for valid, expired, and reused links, and equivalent public responses for existing and nonexistent accounts. It clarifies remaining dependencies.
5. The user confirms; the task moves to To Do and then to In Progress when work starts.
6. Every session and change is linked. If the email provider is not configured, a blocker is recorded without substituting different behavior for the approved behavior.
7. Verify records results and review tied to the specific code revision. The human accepts the result that meets the checks, and it moves to Done.

The password details in this example are neither global Weldon policies nor a complete security specification.

## Example journey: investigation

The user asks whether the identity provider already supports password recovery. A proposed investigation task defines the question, scope, sources, and expected deliverable: a conclusion with evidence, limitations, and a recommendation.

It can meet the Definition of Ready without knowing the answer. Verification assesses the investigation deliverable and may finish without code. If implementation is needed, the result informs the definition of another task.

## Policies discussed in this document

Some policies below have since been implemented; consult the implementation overview for their current behavior.

- Canceling, archiving, or reopening tasks while preserving history.
- Scope changes and returning to Definition during implementation.
- What happens to an In Progress task when a session is interrupted.
- Work in progress limits and start/finish points for measuring time.
- Exceptions, if permitted, and checks that can never be skipped.
