// The menu that opens with "/".
import { isClosed, type Task } from "../../../core/task/task.ts";
import { activeTask, type Workspace } from "../../../core/workspace.ts";
import { commands } from "../flows/guide.ts";
import type { Menus } from "../ui/terminal.ts";

/** Commands that need a reason, and how to ask for it. */
const REASONS = new Map([
  ["/block", "Why?"],
  ["/cancel", "Why?"],
  ["/reject", "What is wrong?"],
]);

async function pickTask(menus: Menus, command: string, tasks: Task[]): Promise<string> {
  const options = tasks.map(({ meta }) => ({ value: meta.id, label: `${meta.id}  ${meta.title}`, hint: meta.status }));
  const id = await menus.choose("Which task?", options);
  return id ? `${command} ${id}` : "";
}

/** The chosen command, plus whatever argument it needs. Empty when dismissed. */
export async function pickCommand(workspace: Workspace, menus: Menus): Promise<string> {
  const open = workspace.registry.list();
  const blocked = open.filter((t) => t.meta.blocked);
  const closed = workspace.registry.list(true).filter((t) => isClosed(t.meta.status));
  const command = await menus.search("Command", commands(activeTask(workspace), open.length, closed.length, blocked.length));
  if (!command) return "";
  if (command === "/task") return pickTask(menus, command, open);
  if (command === "/unblock") return pickTask(menus, command, blocked);
  if (command === "/reopen") return pickTask(menus, command, closed);
  const question = REASONS.get(command);
  if (!question) return command;
  const why = (await menus.input(question))?.trim();
  return why ? `${command} ${why}` : "";
}
