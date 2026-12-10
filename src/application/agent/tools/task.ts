import {
  definitionHash,
  EDITABLE_SECTIONS,
  isClosed,
  NOTE_SECTIONS,
  openQuestions,
  parseSections,
  recordAnswer,
  replaceSection,
  STATUSES,
  type Status,
  TASK_TYPES,
  type TaskType,
} from "../../../domain/task/task.ts";
import { transition } from "../../../domain/workflow/transitions.ts";
import { activateIfFree, block, cancel, reopen, unblock } from "../../workflow/lifecycle.ts";
import { currentCommit } from "../../workflow/workspace.ts";
import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "./tool.ts";

const createTask: Tool = {
  definition: defineTool("create_task", "Capture a need as a new task in backlog.", {
    title: stringType,
    type: { type: "string", enum: [...TASK_TYPES] },
  }),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const type = requiredString(args, "type") as TaskType;
    if (!TASK_TYPES.includes(type)) throw new Error(`Unknown task type: ${type}`);
    const created = workspace.registry.create(requiredString(args, "title"), type);
    const active = activateIfFree(workspace, created.meta.id);
    return `Created ${created.meta.id}${active ? " (now active)" : ""}`;
  },
};

const updateTask: Tool = {
  definition: defineTool(
    "update_task",
    'Replace one section of the active task. In "Acceptance criteria", write one "- [ ] criterion" per line. In "Files", one "- path" per line (folders end in /): only these can be changed.',
    { section: { type: "string", enum: EDITABLE_SECTIONS }, content: stringType },
  ),
  isAllowedIn: (status) => status === "definition" || status === "in_progress" || status === "verify",
  execute({ workspace, task, args }) {
    const section = requiredString(args, "section");
    const allowed =
      task!.meta.status === "definition" ? EDITABLE_SECTIONS : [...NOTE_SECTIONS, "Acceptance criteria"];
    if (!allowed.includes(section))
      throw new Error(`Section "${section}" cannot be changed in ${task!.meta.status}`);
    const content = requiredString(args, "content");
    // The gates only count checkbox lines, so anything else would be silently ignored.
    if (
      section === "Acceptance criteria" &&
      !content
        .trim()
        .split("\n")
        .every((line) => /^\s*(- \[[ xX]\] +\S.*)?$/.test(line))
    ) {
      throw new Error('Write every acceptance criterion as a "- [ ] criterion" line');
    }
    const next = { ...task!, body: replaceSection(task!.body, section, content) };
    if (task!.meta.status !== "definition" && definitionHash(next) !== definitionHash(task!)) {
      throw new Error(
        "Only checking criteria is allowed here; changing scope requires returning to definition",
      );
    }
    workspace.registry.save(next);
    return `Updated "${section}"`;
  },
};

const askQuestion: Tool = {
  definition: defineTool(
    "ask_question",
    "Record a decision that changes the result of what was asked and that neither the request nor the code settles, so only the user can make it. Not for confirming what they said, nor for edge cases, tests or implementation choices they did not bring up. The user is shown the question with your options as a menu. The definition cannot be approved while it is open. Also ask it in your reply.",
    {
      question: { type: "string", description: "One short sentence" },
      options: {
        type: "array",
        items: stringType,
        minItems: 2,
        maxItems: 4,
        description: "Short possible answers in the user's language, your recommendation first",
      },
    },
  ),
  isAllowedIn: (status) => status === "definition",
  execute({ workspace, task, args }) {
    const question = requiredString(args, "question").replace(/\s+/g, " ").trim();
    const current = parseSections(task!.body).get("Open questions") ?? "";
    const options = Array.isArray(args.options)
      ? args.options.filter((o): o is string => typeof o === "string" && !!o.trim())
      : [];
    const suggested = options.slice(0, 4).map((o) => `  - option: ${o.replace(/\s+/g, " ").trim()}`);
    const content = [current, `- [ ] ${question}`, ...suggested].filter(Boolean).join("\n");
    workspace.registry.save({ ...task!, body: replaceSection(task!.body, "Open questions", content) });
    workspace.questionTurns ??= new Map();
    workspace.questionTurns.set(`${task!.meta.id} ${question}`, workspace.turnNumber ?? 0);
    return `Open question recorded: ${question}`;
  },
};

const answerQuestion: Tool = {
  definition: defineTool(
    "answer_question",
    "Record the user's answer to an open question. Only after the user has replied.",
    {
      number: { type: "integer", description: "Position among the open questions, from 1" },
      answer: stringType,
    },
  ),
  isAllowedIn: (status) => status === "definition",
  execute({ workspace, task, args }) {
    const question = openQuestions(task!.body)[Number(args.number) - 1];
    if (!question) throw new Error("There is no open question with that number");
    if (workspace.questionTurns?.get(`${task!.meta.id} ${question}`) === (workspace.turnNumber ?? 0)) {
      throw new Error("The user has not replied since you asked this");
    }
    workspace.registry.save({
      ...task!,
      body: recordAnswer(task!.body, question, requiredString(args, "answer")),
    });
    return `Answered: ${question}`;
  },
};

const requestTransition: Tool = {
  definition: defineTool("request_transition", "Move the active task to another state.", {
    to: { type: "string", enum: STATUSES.filter((s) => s !== "cancelled") },
  }),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, task, args }) {
    if (!task) throw new Error("There is no active task");
    if (workspace.worktrees && task.meta.status === "todo" && args.to === "in_progress") {
      throw new Error("Only the user starts building, from the menu (/approve)");
    }
    const result = transition(task, requiredString(args, "to") as Status, {
      methodology: workspace.methodology,
      revision: currentCommit(workspace),
    });
    if (!result.ok) throw new Error(result.reasons.join("; "));
    workspace.registry.save(result.task);
    return `${task.meta.id} is now ${result.task.meta.status}`;
  },
};

const listTasks: Tool = {
  definition: defineTool("list_tasks", "List every task, including done and cancelled ones.", {}),
  isAllowedIn: alwaysAllowed,
  execute({ workspace }) {
    const lines = workspace.registry
      .list(true)
      .map(
        (t) =>
          `${t.meta.id}  ${t.meta.status}${t.meta.blocked ? ` (blocked: ${t.meta.blocked.reason}; until: ${t.meta.blocked.unblock_when})` : ""}  ${t.meta.title}`,
      );
    return lines.join("\n") || "There are no tasks";
  },
};

const blockTask: Tool = {
  definition: defineTool(
    "block_task",
    "Block the active task when it cannot advance, for example because another task must be done first. Tell the user.",
    { reason: stringType, unblock_when: stringType },
  ),
  isAllowedIn: (status) => status !== undefined && status !== "backlog" && !isClosed(status),
  execute({ workspace, task, args }) {
    return block(
      workspace,
      task!.meta.id,
      requiredString(args, "reason"),
      requiredString(args, "unblock_when"),
    );
  },
};

const unblockTask: Tool = {
  definition: defineTool("unblock_task", "Unblock a task, only once what blocked it is resolved.", {
    id: stringType,
  }),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const id = requiredString(args, "id");
    const result = unblock(workspace, id);
    activateIfFree(workspace, id);
    return result;
  },
};

const cancelTaskTool: Tool = {
  definition: defineTool(
    "cancel_task",
    "Cancel a task that should not be done. The user is asked to confirm.",
    { id: stringType, reason: stringType },
  ),
  isAllowedIn: alwaysAllowed,
  async execute({ workspace, args }) {
    const id = requiredString(args, "id");
    const reason = requiredString(args, "reason");
    const { title, status } = workspace.registry.load(id).meta;
    if (isClosed(status)) throw new Error(`Cannot cancel a ${status} task`);
    if (!(await workspace.confirm?.(`Cancel ${id} "${title}"?\nReason: ${reason}`)))
      throw new Error("The user did not allow cancelling it");
    return cancel(workspace, id, reason);
  },
};

const reopenTaskTool: Tool = {
  definition: defineTool(
    "reopen_task",
    "Reopen a done or cancelled task. It returns to definition and needs the user's approval again.",
    { id: stringType, reason: stringType },
  ),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const id = requiredString(args, "id");
    const result = reopen(workspace, id, requiredString(args, "reason"));
    return `${result}${activateIfFree(workspace, id) ? " (now active)" : ""}`;
  },
};

export const TASK_TOOLS: Tool[] = [
  createTask,
  updateTask,
  askQuestion,
  answerQuestion,
  requestTransition,
  listTasks,
  blockTask,
  unblockTask,
  cancelTaskTool,
  reopenTaskTool,
];
