import { openQuestions, recordAnswer } from "../../../../domain/task/task.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const answerQuestion: Tool = {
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
