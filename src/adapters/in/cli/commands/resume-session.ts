// Which past conversation `--resume` continues.
import * as clack from "@clack/prompts";
import type { SessionSummary } from "../../../../application/sessions/session-repository.ts";

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

/** Without `wanted`, the user picks; without a terminal, the latest one. */
export async function chooseSession(past: SessionSummary[], wanted: string | undefined): Promise<string> {
  const chosen = wanted ? past.find((s) => s.id === wanted)?.id : past[0]?.id;
  if (!chosen) {
    console.error(
      wanted
        ? `Session not found in this project: ${wanted}`
        : "There are no sessions to resume in this project",
    );
    process.exit(1);
  }
  if (wanted || !process.stdin.isTTY) return chosen;
  const answer = await clack.select<string>({
    message: "Which conversation do you want to continue?",
    maxItems: 10,
    options: past.map((s) => ({
      value: s.id,
      label: `${s.used.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}  ${short(s.title)}`,
      hint: s.last && s.last !== s.title ? `last: ${short(s.last)}` : undefined,
    })),
  });
  if (clack.isCancel(answer)) process.exit(0);
  return answer;
}
