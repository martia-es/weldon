// The input box with the status line under it.

import { Box, type Key, Text, useInput, useStdout, useWindowSize } from "ink";
import { createElement as h, useRef, useState } from "react";
import { EMPTY, edit, type Line } from "./line.ts";
import type { ViewProps } from "./mount.ts";

export interface InputOptions {
  status: string;
  placeholder: string;
  history: string[];
  /** The agent's last steps, printed with Ctrl+O. */
  expand?(): string;
}

/** Ctrl+C, or Ctrl+D on an empty line. */
const isExit = (input: string, key: Key, text: string) =>
  key.ctrl && (input === "c" || (input === "d" && !text));

/** The typed line, "/" to open the command menu, or undefined to leave. */
export function inputView({ status, placeholder, history, expand }: InputOptions) {
  return function Input({ done }: ViewProps<string | undefined>) {
    const [line, setLine] = useState<Line>(EMPTY);
    // Keys can arrive faster than React renders.
    const current = useRef<Line>(EMPTY);
    const { write } = useStdout();
    const { columns } = useWindowSize();
    const type = (input: string, key: Key) => {
      current.current = edit(current.current, input, key, history);
      setLine(current.current);
      if (current.current.text === "/" && input === "/") done("/");
    };
    useInput((input, key) => {
      if (isExit(input, key, current.current.text)) return done(undefined);
      if (key.ctrl && input === "o") {
        if (expand) write(`\n${expand()}\n\n`);
        return;
      }
      if (key.return) return done(current.current.text);
      type(input, key);
    });
    const { text, cursor } = line;
    return h(
      Box,
      { flexDirection: "column", marginTop: 1 },
      h(Text, { color: "gray" }, "─".repeat(Math.max(1, columns - 1))),
      h(
        Text,
        null,
        h(Text, { color: "cyan" }, "❯ "),
        text.slice(0, cursor),
        h(Text, { inverse: true }, text[cursor] ?? " "),
        text ? text.slice(cursor + 1) : h(Text, { color: "gray" }, placeholder),
      ),
      h(Text, { color: "gray", wrap: "truncate" }, status),
    );
  };
}
