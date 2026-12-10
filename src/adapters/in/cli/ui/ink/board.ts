// The board and a single task, moved through with the keyboard.

import { Box, type Key, Text, useInput, useWindowSize } from "ink";
import { createElement as h, useState } from "react";
import type { Task } from "../../../../../domain/task/task.ts";
import type { Methodology } from "../../../../../domain/workflow/methodology.ts";
import { type Column, columns, taskText } from "../render-views.ts";
import type { ViewProps } from "./mount.ts";

export type BoardChoice = { id: string; action: "approve" | "work" } | undefined;

export interface Position {
  column: number;
  row: number;
}

/** Left and right skip empty columns. */
export function move(
  board: Column[],
  { column, row }: Position,
  key: { leftArrow?: boolean; rightArrow?: boolean; upArrow?: boolean; downArrow?: boolean },
): Position {
  const step = key.leftArrow ? -1 : key.rightArrow ? 1 : 0;
  for (let next = column + step; step && board[next]; next += step) {
    const length = board[next]!.tasks.length;
    if (length) return { column: next, row: Math.min(row, length - 1) };
  }
  const last = (board[column]?.tasks.length ?? 1) - 1;
  return { column, row: Math.max(0, Math.min(last, row + (key.downArrow ? 1 : key.upArrow ? -1 : 0))) };
}

const WIDE_TERMINAL = 104;
const ACTION_KEYS: Record<string, "approve" | "work"> = { a: "approve", w: "work" };

export function boardView(tasks: Task[], methodology: Methodology) {
  const board = columns(tasks);
  const firstColumnWithTasks = board.findIndex((column) => column.tasks.length);
  const start = { column: Math.max(0, firstColumnWithTasks), row: 0 };

  return function Board({ done }: ViewProps<BoardChoice>) {
    const [at, setAt] = useState(start);
    const [isOpen, setOpen] = useState(false);
    const [scroll, setScroll] = useState(0);
    const size = useWindowSize();
    const selected = board[at.column]?.tasks[at.row];
    const detail = isOpen && selected ? taskText(selected, methodology).split("\n") : [];
    const height = Math.max(5, size.rows - 6);

    const onBoardKey = (input: string, key: Key) => {
      if (key.escape || input === "q") return done(undefined);
      if (!key.return || !selected) return setAt((from) => move(board, from, key));
      setScroll(0);
      setOpen(true);
    };
    const onDetailKey = (input: string, key: Key) => {
      if (key.escape || input === "q") return setOpen(false);
      if (key.upArrow) return setScroll((top) => Math.max(0, top - 1));
      if (key.downArrow) return setScroll((top) => Math.max(0, Math.min(detail.length - height, top + 1)));
      const action = ACTION_KEYS[input];
      if (selected && action) done({ id: selected.meta.id, action });
    };
    useInput((input, key) => {
      if (key.ctrl && input === "c") return done(undefined);
      if (isOpen) onDetailKey(input, key);
      else onBoardKey(input, key);
    });

    if (isOpen && selected) return taskDetail(detail, scroll, height);
    return boardColumns(board, at, size.columns >= WIDE_TERMINAL);
  };
}

const footer = (text: string) => h(Box, { marginTop: 1 }, h(Text, { color: "gray" }, text));

function taskDetail(lines: string[], scroll: number, height: number) {
  const scrollHint = lines.length > height ? "↑↓ scroll · " : "";
  return h(
    Box,
    { flexDirection: "column", marginTop: 1 },
    h(Text, null, lines.slice(scroll, scroll + height).join("\n")),
    footer(`${scrollHint}a approve · w work on it · esc back`),
  );
}

function taskCard(task: Task, isSelected: boolean, withTitle: boolean) {
  const label = withTitle ? `${task.meta.id}  ${task.meta.title}` : task.meta.id;
  return h(Text, { key: task.meta.id, inverse: isSelected, wrap: "truncate" }, label);
}

/** On narrow terminals the board becomes a list grouped by state. */
function boardColumns(board: Column[], at: Position, isWide: boolean) {
  const selected = board[at.column]?.tasks[at.row];
  const visible = board
    .map((column, index) => ({ ...column, index }))
    .filter((column) => isWide || column.tasks.length);
  const columnViews = visible.map(({ title, tasks, index }) =>
    h(
      Box,
      { key: title, flexDirection: "column", ...(isWide ? { width: 15 } : {}) },
      h(Text, { bold: true }, `${title.toUpperCase()} (${tasks.length})`),
      ...tasks.map((task, row) => taskCard(task, index === at.column && row === at.row, !isWide)),
    ),
  );
  return h(
    Box,
    { flexDirection: "column", marginTop: 1 },
    h(Box, { flexDirection: isWide ? "row" : "column", gap: isWide ? 2 : 1 }, ...columnViews),
    selected
      ? h(Box, { marginTop: 1 }, h(Text, { color: "cyan" }, `${selected.meta.id}  ${selected.meta.title}`))
      : null,
    footer("↑↓←→ move · enter open · esc back"),
  );
}
