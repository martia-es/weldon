import assert from "node:assert/strict";
import { test } from "node:test";
import { genAiOutput } from "../src/application/telemetry/observe-application.ts";

test("the model reply is reported as a GenAI assistant message that a backend can read", () => {
  const reply = genAiOutput(
    [
      { type: "thinking", thinking: "Need the files." },
      { type: "text", text: "Estos son los archivos." },
      { type: "toolCall", id: "c1", name: "list_files", arguments: {} },
    ],
    "toolUse",
  );
  assert.deepEqual(reply, [
    {
      role: "assistant",
      finish_reason: "toolUse",
      parts: [
        { type: "reasoning", content: "Need the files." },
        { type: "text", content: "Estos son los archivos." },
        { type: "tool_call", id: "c1", name: "list_files", arguments: {} },
      ],
    },
  ]);
});

test("a plain text reply becomes one text part", () => {
  assert.deepEqual(genAiOutput("Hola", "stop"), [
    { role: "assistant", finish_reason: "stop", parts: [{ type: "text", content: "Hola" }] },
  ]);
});
