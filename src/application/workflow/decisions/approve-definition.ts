import {
  allowedFiles,
  assumptions,
  criteria,
  openQuestions,
  parseSections,
  recordAnswer,
  suggestedAnswers,
  type Task,
} from "../../../domain/task/task.ts";
import type { Methodology } from "../../../domain/workflow/methodology.ts";
import { approveDefinition } from "../../../domain/workflow/transitions.ts";
import type { TaskDecisionUI } from "../../user-interface/task-decision-ui.ts";
import type { TaskDecisionDependencies } from "./decision-context.ts";
import { startImplementation } from "./start-implementation.ts";

export function isDefinitionReadyToApprove(task: Task, methodology: Methodology): boolean {
  // A dry run: nothing is saved.
  return (
    openQuestions(task.body).length === 0 && approveDefinition(task, "preview", { methodology }).result.ok
  );
}

export async function offerDefinitionDecision(
  dependencies: TaskDecisionDependencies,
  task: Task,
): Promise<boolean> {
  const { workspace, ui, userName } = dependencies;
  const { id } = task.meta;
  if (openQuestions(task.body).length > 0) return answerOpenQuestions(dependencies, id);
  if (!isDefinitionReadyToApprove(task, workspace.methodology)) return false;

  ui.print(formatDefinitionSummary(task, ui.wrap));
  let choice: string | undefined;
  do {
    choice = await ui.choose("The definition is ready. What now?", [
      { value: "build", label: "Approve and build", hint: "the agent starts writing code" },
      { value: "change", label: "Change something", hint: "keep talking" },
      { value: "full", label: "Show the full definition" },
    ]);
    if (choice === "full") ui.print(formatDefinition(task, ui.wrap));
  } while (choice === "full");
  if (choice !== "build") return false;

  const { result } = approveDefinition(task, userName, { methodology: workspace.methodology });
  if (!result.ok) throw new Error(result.reasons.join("; "));
  workspace.registry.save(result.task);
  return startImplementation(dependencies, id);
}

/** One menu per open question. Answers are saved as they are given. */
async function answerOpenQuestions(
  { workspace, ui, sendToAgent }: TaskDecisionDependencies,
  id: string,
): Promise<boolean> {
  const answers: string[] = [];
  for (const question of openQuestions(workspace.registry.load(id).body)) {
    const answer = await askQuestion(
      ui,
      question,
      suggestedAnswers(workspace.registry.load(id).body, question),
    );
    if (!answer?.trim()) return false;
    const task = workspace.registry.load(id);
    workspace.registry.save({ ...task, body: recordAnswer(task.body, question, answer) });
    answers.push(`- ${question} → ${answer}`);
  }
  return sendToAgent(
    `[Weldon] The user answered, and the answers are recorded:\n${answers.join("\n")}\nComplete the definition.`,
  );
}

/** Undefined when the user dismisses it. */
async function askQuestion(
  ui: TaskDecisionUI,
  question: string,
  suggested: string[],
): Promise<string | undefined> {
  if (suggested.length === 0) return ui.input(question);
  // Numbers, so no suggested text can collide with "something else".
  const choice = await ui.choose(question, [
    ...suggested.map((label, index) => ({
      value: index,
      label,
      hint: index === 0 ? "recommended" : undefined,
    })),
    { value: -1, label: "Something else…" },
  ]);
  if (choice === undefined) return undefined;
  return suggested[choice] ?? ui.input(question);
}

/** What the user needs to decide; the rest is one menu option away. */
function formatDefinitionSummary(task: Task, wrap: TaskDecisionUI["wrap"]): string {
  const bulletList = (items: string[]) => wrap(items.map((item) => `• ${item}`).join("\n"));
  const files = allowedFiles(task.body);
  const assumed = assumptions(task.body);
  return [
    `\n${task.meta.id}  ${task.meta.title}`,
    `\nDone when\n${bulletList(criteria(task.body).map((criterion) => criterion.text))}`,
    ...(files.length ? [`\nFiles it may change\n${bulletList(files)}`] : []),
    ...(assumed.length ? [`\n⚠ Assumed without asking you\n${bulletList(assumed)}`] : []),
  ].join("\n");
}

function formatDefinition(task: Task, wrap: TaskDecisionUI["wrap"]): string {
  const filled = [...parseSections(task.body)].filter(([title, content]) => content && title !== "History");
  return filled.map(([title, content]) => `\n${title}\n${wrap(content)}`).join("\n");
}
