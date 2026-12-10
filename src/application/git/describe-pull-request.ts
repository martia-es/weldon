// What a pull request says about its task. It is published, so only chosen parts of the task go in, filtered:
// never commands, their output, the history, the free notes or who approved.
import { assumptions, criteria, parseSections, type Task } from "../../domain/task/task.ts";

/** What this machine knows must not be published. */
export interface SensitiveData {
  /** Project folders: paths inside them are made relative. */
  folders: string[];
  /** Values of keys and tokens in use. */
  secrets: string[];
}

const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[redacted]"],
  [/\b(sk-|gh[pousr]_|github_pat_|glpat-|npm_|xox[abprs]-)[\w-]{16,}/g, "[redacted]"],
  [/\b(AKIA[0-9A-Z]{16}|AIza[\w-]{30,})/g, "[redacted]"],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[redacted]"],
  [/\b(Bearer|Basic) +[\w.~+/=-]{8,}/g, "$1 [redacted]"],
  [/(\b[a-z][\w+.-]*:\/\/)[^\s/@]+@/gi, "$1[redacted]@"],
  // NAME_TOKEN=value, password: value…
  [
    /([\w-]*(?:api[_-]?key|token|secret|passw(?:or)?d|contraseña|credential)[\w-]*["']?\s*[:=]\s*["']?)(?!\[redacted|Bearer |Basic )[^\s"'`,;]{4,}/gi,
    "$1[redacted]",
  ],
];

const LOCAL_PATHS = [
  /\bfile:\/\/[^\s`'")\]]+/g,
  /(?<![\w.:/-])(~|\/(Users|home|root|private|var|tmp|opt|Volumes|etc|mnt|srv|usr))\/[^\s`'")\]]*/g,
  /\b[A-Za-z]:\\[^\s`'")\]]+/g,
  /[^\s`'"(]*\.worktrees\/[^\s`'")\]]*/g,
];

/** Code blocks are where command output gets pasted. */
function withoutCodeBlocks(text: string): string {
  let fenced = false;
  return text
    .split("\n")
    .flatMap((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
        return fenced ? ["_(code block omitted)_"] : [];
      }
      return fenced ? [] : [line];
    })
    .join("\n");
}

function sanitize(
  text: string,
  { folders, secrets }: SensitiveData,
  maxLines = 15,
  maxLength = 1000,
): string {
  let result = withoutCodeBlocks(text);
  for (const secret of secrets) result = result.replaceAll(secret, "[redacted]");
  for (const [pattern, replacement] of SECRETS) result = result.replace(pattern, replacement);
  for (const folder of [...folders].sort((a, b) => b.length - a.length))
    result = result.replaceAll(`${folder}/`, "").replaceAll(folder, ".");
  for (const pattern of LOCAL_PATHS) result = result.replace(pattern, "[local path]");
  // A mention would notify someone, and an open comment would hide the rest.
  result = result
    .replaceAll("<!--", "")
    .replace(/(?<![\w`/.[])@[A-Za-z0-9][\w/-]*/g, "`$&`")
    .trim();
  const short = result.split("\n").slice(0, maxLines).join("\n").slice(0, maxLength);
  return short === result ? result : `${short.trimEnd()} …`;
}

/** The checks run on the accepted revision, by name: their commands and output stay here. */
function checks(task: Task): { revision?: string; results: [string, boolean][] } {
  const revision = task.meta.approvals.findLast((a) => a.kind === "result" && !a.invalidated)?.revision;
  const latest = new Map(
    task.meta.verifications.filter((v) => v.revision === revision).map((v) => [v.check, v.exit_code === 0]),
  );
  return { revision, results: [...latest] };
}

export function describePullRequest(task: Task, hidden: SensitiveData): { title: string; body: string } {
  const all = parseSections(task.body);
  const clean = (text: string) => sanitize(text, hidden);
  const items = (lines: string[]) => lines.slice(0, 30).map((line) => sanitize(line, hidden, 1, 300));
  const block = (title: string, content: string) => (content ? `## ${title}\n\n${content}` : "");

  const asked = ["Problem", "Expected outcome", "Scope", "Out of scope"]
    .flatMap((name) => {
      const content = clean(all.get(name) ?? "");
      return content ? [`**${name}**\n\n${content}`] : [];
    })
    .join("\n\n");

  const answered = [...(all.get("Open questions") ?? "").matchAll(/^- \[[xX]\] +(.+)$/gm)].map((m) => m[1]!);
  const assumed = assumptions(task.body);
  const list = (lines: string[]) =>
    items(lines)
      .map((line) => `- ${line}`)
      .join("\n");
  const decided = [
    answered.length ? `**Answered questions**\n\n${list(answered)}` : "",
    assumed.length ? `**Assumed without asking**\n\n${list(assumed)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const accepted = criteria(task.body);
  const checklist = items(accepted.map((c) => c.text))
    .map((text, i) => `- [${accepted[i]!.checked ? "x" : " "}] ${text}`)
    .join("\n");

  const { revision, results } = checks(task);
  const verified = [
    results.length
      ? list(results.map(([name, passed]) => `${name}: ${passed ? "passed" : "failed"}`))
      : "No automated checks were recorded.",
    revision ? `Result accepted at commit ${revision.slice(0, 7)}.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const body = [
    block("What was asked", asked),
    block("What was decided", decided),
    block("Acceptance criteria", checklist),
    block("Checks", verified),
    `---\nWeldon task ${task.meta.id} (${task.meta.type}).`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { title: sanitize(task.meta.title, hidden, 1, 200), body };
}
