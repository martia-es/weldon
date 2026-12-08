// Shows one Ink view until it hands back a result, then removes it. The conversation above stays as plain text.
import { createElement, useEffect, useState, type FunctionComponent } from "react";
import { render } from "ink";

export type ViewProps<T> = { done(result: T): void };

export async function mount<T>(view: FunctionComponent<ViewProps<T>>): Promise<T> {
  let finish!: (result: T) => void;
  const result = new Promise<T>((resolve) => (finish = resolve));
  const Host = () => {
    const [closed, setClosed] = useState(false);
    // Closing the line reader stops the keyboard and Ink does not always start it again. This runs once Ink listens.
    useEffect(() => void setImmediate(() => process.stdin.read(0)), []);
    // Empties the screen area before unmounting, so the view does not stay behind.
    return closed ? null : createElement(view, { done: (value: T) => (setClosed(true), setImmediate(finish, value)) });
  };
  // Nothing else may be holding Node open while the view waits for a key.
  const alive = setInterval(() => {}, 60_000);
  const app = render(createElement(Host), { exitOnCtrlC: false, patchConsole: false });
  try {
    return await result;
  } finally {
    const exited = app.waitUntilExit();
    app.unmount();
    await exited;
    // Ink lets go of the keyboard, and Node would exit while a menu or the line reader still needs it.
    process.stdin.ref();
    clearInterval(alive);
  }
}
