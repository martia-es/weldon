// Prepares content for a trace: masks the secrets it recognizes (it can miss some) and bounds its size.

const MASK = "****";
const MAX_LENGTH = 16_384;
const SECRET_NAME =
  "(?:api[_-]?key|password|passwd|secret|authorization|access[_-]?token|refresh[_-]?token|private[_-]?key|credential|cookie)";
const SECRET_FIELD = new RegExp(`${SECRET_NAME}|bearer`, "i");

const SECRET_TEXT: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, MASK],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, `Bearer ${MASK}`],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MASK], // JWT
  [/\bsk-[A-Za-z0-9_-]{16,}/g, MASK], // OpenAI, Anthropic
  [/\bmtk_[A-Za-z0-9]{10,}/g, MASK], // MemTrace
  [/\bAKIA[0-9A-Z]{16}\b/g, MASK], // AWS
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/g, MASK], // GitHub
  [/\bAIza[0-9A-Za-z_-]{35}/g, MASK], // Google
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, MASK], // Slack
  [/(?<=:\/\/)[^/\s:@]+:[^/\s@]+(?=@)/g, MASK], // user:password@host
  // `password=hunter2` or `"api_key": "x"` inside free text.
  [
    new RegExp(`(\\b[\\w-]*${SECRET_NAME}[\\w-]*["']?\\s*[:=]\\s*["']?)([^\\s"',;&}\\]]+)`, "gi"),
    `$1${MASK}`,
  ],
];

const scrub = (text: string) =>
  SECRET_TEXT.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);

export function redact(value: unknown): string | undefined {
  if (value === undefined) return;
  try {
    const text =
      typeof value === "string"
        ? scrub(value)
        : JSON.stringify(value, (name, item) => {
            if (SECRET_FIELD.test(name)) return MASK;
            return typeof item === "string" ? scrub(item) : item;
          });
    return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…[truncated]` : text;
  } catch {
    return "[unserializable]";
  }
}
