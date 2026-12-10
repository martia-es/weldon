import { parseSections, replaceSection } from "../../../../domain/task/task.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const askQuestion: Tool = {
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
