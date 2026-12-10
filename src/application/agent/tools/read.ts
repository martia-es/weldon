import { alwaysAllowed, defineTool, requiredString, stringType, type Tool } from "./tool.ts";

const READ_LIMIT = 50_000;

/** Whole lines from `offset`, saying what was left out so the model does not take a part for the whole. */
function paginate(content: string, offset: number, limit?: number): string {
  const lines = content.split("\n");
  const wanted = lines.slice(offset - 1, limit ? offset - 1 + limit : undefined);
  const rest = wanted.join("\n");
  if (rest.length <= READ_LIMIT) return rest;
  const end = rest.lastIndexOf("\n", READ_LIMIT);
  // A single line longer than the limit is cut, and the next page starts after it.
  const shown = rest.slice(0, end > 0 ? end : READ_LIMIT);
  const last = offset + shown.split("\n").length - 1;
  const cut = end > 0 ? "" : ` Line ${last} was cut.`;
  const more = last < lines.length ? ` Call read_file with offset ${last + 1} to continue.` : "";
  return `${shown}\n[Truncated: lines ${offset}-${last} of ${lines.length}.${cut}${more}]`;
}

const readFileDefinition = defineTool(
  "read_file",
  "Read a project file. After a search, pass offset and limit to read only what you need. Long files come in parts.",
  {
    path: stringType,
    offset: { type: "integer", minimum: 1, description: "First line to read, from 1" },
    limit: { type: "integer", minimum: 1, description: "Number of lines" },
  },
);

const readFile: Tool = {
  definition: { ...readFileDefinition, parameters: { ...readFileDefinition.parameters, required: ["path"] } },
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    const content = workspace.files.read(workspace.root, requiredString(args, "path"));
    const whole = (value: unknown) => Math.max(0, Math.trunc(Number(value)) || 0);
    return paginate(content, whole(args.offset) || 1, whole(args.limit));
  },
};

const listFiles: Tool = {
  definition: defineTool("list_files", "List the project files. Use it before searching or reading.", {}),
  isAllowedIn: alwaysAllowed,
  execute({ workspace }) {
    const files = workspace.files.list(workspace.root).sort();
    const more = files.length > 500 ? `\n(${files.length - 500} more)` : "";
    return files.slice(0, 500).join("\n") + more || "The project has no files";
  },
};

const searchText: Tool = {
  definition: defineTool(
    "search",
    "Find lines matching a regular expression (POSIX extended, as in grep -E) in project files. Combine alternatives with | to search once.",
    { pattern: stringType },
  ),
  isAllowedIn: alwaysAllowed,
  execute({ workspace, args }) {
    return (
      workspace.files.search(workspace.root, requiredString(args, "pattern"), 50).join("\n") || "No matches"
    );
  },
};

export const READ_TOOLS: Tool[] = [readFile, listFiles, searchText];
