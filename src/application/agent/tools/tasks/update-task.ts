import {
  definitionHash,
  EDITABLE_SECTIONS,
  NOTE_SECTIONS,
  replaceSection,
} from "../../../../domain/task/task.ts";
import { defineTool, requiredString, stringType, type Tool } from "../tool.ts";

export const updateTask: Tool = {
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
