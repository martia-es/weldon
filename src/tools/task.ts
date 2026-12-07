import { definitionHash, EDITABLE_SECTIONS, NOTE_SECTIONS, openQuestions, recordAnswer, replaceSection, sections, STATUSES, TASK_TYPES, type Status, type TaskType } from "../task.ts";
import { transition } from "../transitions.ts";
import { activate } from "../workspace.ts";
import { always, spec, string, text, type Tool } from "./tool.ts";

const createTask: Tool = {
  spec: spec("create_task", "Capture a need as a new task in backlog.", { title: string, type: { type: "string", enum: [...TASK_TYPES] } }),
  allowedIn: always,
  execute({ workspace, args }) {
    const type = text(args, "type") as TaskType;
    if (!TASK_TYPES.includes(type)) throw new Error(`Unknown task type: ${type}`);
    const created = workspace.registry.create(text(args, "title"), type);
    if (!workspace.activeTaskId) activate(workspace, created.meta.id);
    return `Created ${created.meta.id}${workspace.activeTaskId === created.meta.id ? " (now active)" : ""}`;
  },
};

const updateTask: Tool = {
  spec: spec("update_task", "Replace one section of the active task. In \"Acceptance criteria\", write one \"- [ ] criterion\" per line. In \"Files\", one \"- path\" per line (folders end in /): only these can be changed.", { section: { type: "string", enum: EDITABLE_SECTIONS }, content: string }),
  allowedIn: (status) => status === "definition" || status === "in_progress" || status === "verify",
  execute({ workspace, task, args }) {
    const section = text(args, "section");
    const allowed = task!.meta.status === "definition" ? EDITABLE_SECTIONS : [...NOTE_SECTIONS, "Acceptance criteria"];
    if (!allowed.includes(section)) throw new Error(`Section "${section}" cannot be changed in ${task!.meta.status}`);
    const content = text(args, "content");
    // The gates only count checkbox lines, so anything else would be silently ignored.
    if (section === "Acceptance criteria" && !content.trim().split("\n").every((line) => /^\s*(- \[[ xX]\] +\S.*)?$/.test(line))) {
      throw new Error('Write every acceptance criterion as a "- [ ] criterion" line');
    }
    const next = { ...task!, body: replaceSection(task!.body, section, content) };
    if (task!.meta.status !== "definition" && definitionHash(next) !== definitionHash(task!)) {
      throw new Error("Only checking criteria is allowed here; changing scope requires returning to definition");
    }
    workspace.registry.save(next);
    return `Updated "${section}"`;
  },
};

const askQuestion: Tool = {
  spec: spec("ask_question", "Record a decision that changes the behavior and that only the user can make. The user is shown the question with your options as a menu. The definition cannot be approved while it is open. Also ask it in your reply.", { question: { type: "string", description: "One short sentence" }, options: { type: "array", items: string, minItems: 2, maxItems: 4, description: "Short possible answers in the user's language, your recommendation first" } }),
  allowedIn: (status) => status === "definition",
  execute({ workspace, task, args }) {
    const question = text(args, "question").replace(/\s+/g, " ").trim();
    const current = sections(task!.body).get("Open questions") ?? "";
    const options = Array.isArray(args.options) ? args.options.filter((o): o is string => typeof o === "string" && !!o.trim()) : [];
    const suggested = options.slice(0, 4).map((o) => `  - option: ${o.replace(/\s+/g, " ").trim()}`);
    const content = [current, `- [ ] ${question}`, ...suggested].filter(Boolean).join("\n");
    workspace.registry.save({ ...task!, body: replaceSection(task!.body, "Open questions", content) });
    (workspace.asked ??= new Map()).set(`${task!.meta.id} ${question}`, workspace.turn ?? 0);
    return `Open question recorded: ${question}`;
  },
};

const answerQuestion: Tool = {
  spec: spec("answer_question", "Record the user's answer to an open question. Only after the user has replied.", { number: { type: "integer", description: "Position among the open questions, from 1" }, answer: string }),
  allowedIn: (status) => status === "definition",
  execute({ workspace, task, args }) {
    const question = openQuestions(task!.body)[Number(args.number) - 1];
    if (!question) throw new Error("There is no open question with that number");
    if (workspace.asked?.get(`${task!.meta.id} ${question}`) === (workspace.turn ?? 0)) {
      throw new Error("The user has not replied since you asked this");
    }
    workspace.registry.save({ ...task!, body: recordAnswer(task!.body, question, text(args, "answer")) });
    return `Answered: ${question}`;
  },
};

const requestTransition: Tool = {
  spec: spec("request_transition", "Move the active task to another state.", { to: { type: "string", enum: [...STATUSES] } }),
  allowedIn: always,
  execute({ workspace, task, args }) {
    if (!task) throw new Error("There is no active task");
    if (workspace.isolated && task.meta.status === "todo" && args.to === "in_progress") {
      throw new Error("Only the user starts building, from the menu (/approve)");
    }
    const result = transition(task, text(args, "to") as Status, { methodology: workspace.methodology, revision: workspace.revision() });
    if (!result.ok) throw new Error(result.reasons.join("; "));
    workspace.registry.save(result.task);
    return `${task.meta.id} is now ${result.task.meta.status}`;
  },
};

export const TASK_TOOLS: Tool[] = [createTask, updateTask, askQuestion, answerQuestion, requestTransition];
