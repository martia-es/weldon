// The board and a single task, moved through with the keyboard.
import { createElement as h, useState } from "react";
import { Box, Text, useInput, useWindowSize } from "ink";
import type { Task } from "../../../../../domain/task/task.ts";
import type { Methodology } from "../../../../../domain/workflow/methodology.ts";
import { columns, taskText, type Column } from "../views.ts";
import type { ViewProps } from "./mount.ts";

export type BoardChoice = { id: string; action: "approve" | "work" } | undefined;

export interface Position {
  column: number;
  row: number;
}

/** Left and right skip empty columns. */
export function move(board: Column[], { column, row }: Position, key: { leftArrow?: boolean; rightArrow?: boolean; upArrow?: boolean; downArrow?: boolean }): Position {
  const step = key.leftArrow ? -1 : key.rightArrow ? 1 : 0;
  for (let next = column + step; step && board[next]; next += step) {
    const length = board[next]!.tasks.length;
    if (length) return { column: next, row: Math.min(row, length - 1) };
  }
  const last = (board[column]?.tasks.length ?? 1) - 1;
  return { column, row: Math.max(0, Math.min(last, row + (key.downArrow ? 1 : key.upArrow ? -1 : 0))) };
}

const WIDE = 104;

export function boardView(tasks: Task[], methodology: Methodology) {
  const board = columns(tasks);
  const first = { column: Math.max(0, board.findIndex((c) => c.tasks.length)), row: 0 };

  return function Board({ done }: ViewProps<BoardChoice>) {
    const [at, setAt] = useState(first);
    const [open, setOpen] = useState(false);
    const [scroll, setScroll] = useState(0);
    const size = useWindowSize();
    const selected = board[at.column]?.tasks[at.row];
    const detail = open && selected ? taskText(selected, methodology).split("\n") : [];
    const height = Math.max(5, size.rows - 6);

    useInput((input, key) => {
      if (key.ctrl && input === "c") return done(undefined);
      if (!open) {
        if (key.escape || input === "q") return done(undefined);
        if (key.return && selected) return (setScroll(0), setOpen(true));
        return setAt((from) => move(board, from, key));
      }
      if (key.escape || input === "q") return setOpen(false);
      if (key.upArrow) return setScroll((top) => Math.max(0, top - 1));
      if (key.downArrow) return setScroll((top) => Math.max(0, Math.min(detail.length - height, top + 1)));
      if (selected && (input === "a" || input === "w")) done({ id: selected.meta.id, action: input === "a" ? "approve" : "work" });
    });

    const footer = (text: string) => h(Box, { marginTop: 1 }, h(Text, { color: "gray" }, text));
    if (open && selected) {
      const more = detail.length > height ? "↑↓ scroll · " : "";
      return h(Box, { flexDirection: "column", marginTop: 1 }, h(Text, null, detail.slice(scroll, scroll + height).join("\n")), footer(`${more}a approve · w work on it · esc back`));
    }

    const card = (task: Task, selectedCard: boolean, withTitle: boolean) =>
      h(Text, { key: task.meta.id, inverse: selectedCard, wrap: "truncate" }, withTitle ? `${task.meta.id}  ${task.meta.title}` : task.meta.id);
    const wide = size.columns >= WIDE;
    // On narrow terminals the board becomes a list grouped by state.
    const shown = board.map((column, i) => ({ ...column, index: i })).filter((column) => wide || column.tasks.length);
    return h(
      Box,
      { flexDirection: "column", marginTop: 1 },
      h(
        Box,
        { flexDirection: wide ? "row" : "column", gap: wide ? 2 : 1 },
        ...shown.map(({ title, tasks, index }) =>
          h(
            Box,
            { key: title, flexDirection: "column", ...(wide ? { width: 15 } : {}) },
            h(Text, { bold: true }, `${title.toUpperCase()} (${tasks.length})`),
            ...tasks.map((task, row) => card(task, index === at.column && row === at.row, !wide)),
          ),
        ),
      ),
      selected ? h(Box, { marginTop: 1 }, h(Text, { color: "cyan" }, `${selected.meta.id}  ${selected.meta.title}`)) : null,
      footer("↑↓←→ move · enter open · esc back"),
    );
  };
}
