// The "/" commands. Each one is defined once: its help, when the menu offers it, what the menu asks and what it does.
import { harnessMessage, type Session } from "../../../../application/agent/session.ts";
import type { ActiveModel } from "../../../../application/models/language-model.ts";
import type { TaskDecisionDependencies } from "../../../../application/workflow/decisions/decision-context.ts";
import { rejectAndAskForFix } from "../../../../application/workflow/decisions/review-result.ts";
import { offerNextDecisions } from "../../../../application/workflow/task-decisions.ts";
import { block, cancel, reopen, unblock } from "../../../../application/workflow/task-lifecycle.ts";
import { activate, activeTask, type Workspace } from "../../../../application/workflow/workspace.ts";
import { isClosed, type Task } from "../../../../domain/task/task.ts";
import { INTRO } from "../conversation-guide.ts";
import { boardText, taskText } from "../ui/render-views.ts";
import type { Menus } from "../ui/terminal.ts";

export interface CommandContext {
  flow: TaskDecisionDependencies;
  session: Pick<Session, "addMessage">;
  model: ActiveModel;
  /** The active task when the command was typed. */
  task: Task | undefined;
  /** The steps the agent took. */
  details(): string;
}

export interface CommandArguments {
  /** First word after the command. */
  argument: string | undefined;
  /** Everything after the command. */
  text: string;
}

/** What the loop must do afterwards: leave, or show the next step again. */
// biome-ignore lint/suspicious/noConfusingVoidType: most commands return nothing.
export type Outcome = "quit" | "repeat-hint" | void;

/** The tasks a command can act on. */
interface Tasks {
  active: Task | undefined;
  open: Task[];
  blocked: Task[];
  closed: Task[];
}

interface Command {
  name: string;
  /** What to type after the name, as shown in the help. */
  args?: string;
  summary: string;
  /** Listed on the welcome screen. */
  featured?: boolean;
  /** Whether the menu offers it now. Always, when absent. */
  offered?(tasks: Tasks): boolean;
  /** What the menu asks after picking it. Undefined when the user dismisses it. */
  ask?(menus: Menus, tasks: Tasks): Promise<string | undefined>;
  run(context: CommandContext, typed: CommandArguments): Outcome | Promise<Outcome>;
}

const whichTask = (list: "open" | "blocked" | "closed") => (menus: Menus, tasks: Tasks) =>
  menus.choose(
    "Which task?",
    tasks[list].map(({ meta }) => ({
      value: meta.id,
      label: `${meta.id}  ${meta.title}`,
      hint: meta.status,
    })),
  );

const reason = (question: string) => async (menus: Menus) => (await menus.input(question))?.trim();

/** Records a command in the transcript, so the model knows about it. */
function reportToModel({ flow, session }: CommandContext, result: string): void {
  flow.ui.print(result);
  session.addMessage(harnessMessage(`The user ran a command: ${result}`));
}

/** In the order the menu and the help show them. */
const COMMANDS: Command[] = [
  {
    name: "/approve",
    summary: "review and decide on the current task",
    offered: ({ active }) =>
      !active?.meta.blocked && ["definition", "todo", "verify"].includes(active?.meta.status ?? ""),
    // Brings back a menu that was dismissed.
    run: ({ flow }) => offerNextDecisions(flow),
  },
  {
    name: "/reject",
    args: "<reason>",
    summary: "send the result back with a reason",
    offered: ({ active }) => active?.meta.status === "verify",
    ask: reason("What is wrong?"),
    async run({ flow, task }, { text }) {
      if (task?.meta.status !== "verify" || !text)
        return flow.ui.print("Usage, with a task in verify: /reject <reason>");
      if (await rejectAndAskForFix(flow, task.meta.id, text)) await offerNextDecisions(flow);
    },
  },
  {
    name: "/task",
    featured: true,
    args: "<id>",
    summary: "open a task",
    offered: ({ open }) => open.length > 0,
    ask: whichTask("open"),
    async run({ flow }, { argument }) {
      activate(flow.workspace, argument ?? "");
      flow.ui.print(taskText(activeTask(flow.workspace)!, flow.workspace.methodology));
      await offerNextDecisions(flow);
    },
  },
  {
    name: "/block",
    args: "<reason>",
    summary: "stop the current task until something happens",
    offered: ({ active }) =>
      !!active && !active.meta.blocked && active.meta.status !== "backlog" && !isClosed(active.meta.status),
    ask: reason("Why?"),
    async run(context, { text }) {
      const { flow, task } = context;
      if (!task || !text) return flow.ui.print("Usage, with an open task: /block <reason>");
      const until = await flow.ui.input("What would unblock it?");
      if (until?.trim()) reportToModel(context, block(flow.workspace, task.meta.id, text, until.trim()));
    },
  },
  {
    name: "/unblock",
    args: "[id]",
    summary: "resume a blocked task",
    offered: ({ blocked }) => blocked.length > 0,
    ask: whichTask("blocked"),
    async run(context, { argument }) {
      const { flow, task } = context;
      const id = argument ?? task?.meta.id;
      if (!id) return flow.ui.print("Usage: /unblock <id>");
      reportToModel(context, unblock(flow.workspace, id));
      activate(flow.workspace, id);
      await offerNextDecisions(flow);
    },
  },
  {
    name: "/cancel",
    args: "<reason>",
    summary: "drop the current task",
    offered: ({ active }) => !!active && !isClosed(active.meta.status),
    ask: reason("Why?"),
    run(context, { text }) {
      const { flow, task } = context;
      if (!task || !text) return flow.ui.print("Usage, with an open task: /cancel <reason>");
      reportToModel(context, cancel(flow.workspace, task.meta.id, text));
    },
  },
  {
    name: "/reopen",
    args: "<id>",
    summary: "bring back a done or cancelled task",
    offered: ({ closed }) => closed.length > 0,
    ask: whichTask("closed"),
    async run(context, { argument, text }) {
      const { flow } = context;
      if (!argument) return flow.ui.print("Usage: /reopen <id>");
      const why = text.split(/\s+/).slice(1).join(" ") || (await flow.ui.input("Why reopen it?"))?.trim();
      if (!why) return;
      reportToModel(context, reopen(flow.workspace, argument, why));
      activate(flow.workspace, argument);
    },
  },
  {
    name: "/board",
    featured: true,
    summary: "list tasks",
    async run({ flow }) {
      const { registry, methodology } = flow.workspace;
      const tasks = registry.list();
      if (tasks.length === 0) return flow.ui.print("No tasks yet");
      const menus = flow.ui as Menus;
      if (!menus.board) return flow.ui.print(boardText(tasks));
      const choice = await menus.board(tasks, methodology);
      if (!choice) return;
      activate(flow.workspace, choice.id);
      // "approve" brings up the decision; the menu is still the only way to approve.
      if (choice.action === "approve") await offerNextDecisions(flow);
      return "repeat-hint";
    },
  },
  {
    name: "/done",
    summary: "list finished and cancelled tasks",
    offered: ({ closed }) => closed.length > 0,
    run({ flow }) {
      const closed = flow.workspace.registry.list(true).filter((t) => isClosed(t.meta.status));
      flow.ui.print(
        closed.map(({ meta }) => `${meta.id}  ${meta.status.padEnd(10)}${meta.title}`).join("\n") ||
          "Nothing finished yet",
      );
    },
  },
  {
    name: "/model",
    featured: true,
    args: "[name]",
    summary: "change the model for this session",
    async run({ flow, model }, { argument }) {
      let name = argument;
      if (!name) {
        const others = (await model.available()).filter((other) => other !== model.name);
        name = await flow.ui.choose(
          "Which model?",
          [model.name, ...others].map((value) => ({
            value,
            label: value,
            hint: value === model.name ? "current" : undefined,
          })),
        );
      }
      if (!name || name === model.name) return;
      await model.use(name);
      flow.ui.print(`Model: ${model.name}, for this session. "weldon setup" changes the default.`);
    },
  },
  {
    name: "/details",
    summary: "expand the agent's last steps",
    run: ({ flow, details }) => flow.ui.print(details()),
  },
  {
    name: "/help",
    featured: true,
    summary: "how Weldon works",
    run({ flow }) {
      flow.ui.print(help());
      return "repeat-hint";
    },
  },
  { name: "/quit", summary: "exit", featured: true, run: () => "quit" },
];

const usage = ({ name, args }: Command) => (args ? `${name} ${args}` : name);

/** The commands worth knowing from the start. */
export const featuredCommands = () =>
  COMMANDS.filter((command) => command.featured)
    .map(usage)
    .join("  ");

const findCommand = (name: string) => COMMANDS.find((command) => command.name === name);

function help(): string {
  const list = COMMANDS.map((command) => `  ${usage(command).padEnd(20)}${command.summary}`);
  return `${INTRO}

Type / to pick a command, or write it:
${list.join("\n")}

Esc or Ctrl+C stop a reply. Ctrl+O also expands the steps the agent took.`;
}

/** `input` is a trimmed line starting with "/". */
export async function runCommand(input: string, context: CommandContext): Promise<Outcome> {
  const [name = "", argument] = input.split(/\s+/);
  const command = findCommand(name);
  if (!command) return context.flow.ui.print(`Unknown command: ${name}`);
  return command.run(context, { argument, text: input.slice(name.length).trim() });
}

/** The menu that opens with "/": the chosen command plus what it needs. Empty when dismissed. */
export async function pickCommand(workspace: Workspace, menus: Menus): Promise<string> {
  const open = workspace.registry.list();
  const tasks: Tasks = {
    active: activeTask(workspace),
    open,
    blocked: open.filter((t) => t.meta.blocked),
    closed: workspace.registry.list(true).filter((t) => isClosed(t.meta.status)),
  };
  const offered = COMMANDS.filter((command) => command.offered?.(tasks) ?? true);
  const name = await menus.search(
    "Command",
    offered.map((c) => ({ value: c.name, label: `${c.name.padEnd(10)}${c.summary}` })),
  );
  const command = name ? findCommand(name) : undefined;
  if (!command) return "";
  if (!command.ask) return command.name;
  const answer = await command.ask(menus, tasks);
  return answer ? `${command.name} ${answer}` : "";
}
