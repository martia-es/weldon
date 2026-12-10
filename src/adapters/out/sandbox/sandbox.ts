import { execFileSync, spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { RunResult } from "../../../ports/machine.ts";

export const hasSandbox = () => process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");

const resolveSymlinks = (path: string) => (existsSync(path) ? realpathSync(path) : path);

function gitDirs(root: string): string[] {
  try {
    const out = execFileSync("git", ["rev-parse", "--git-dir", "--git-common-dir"], {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .toString()
      .trim()
      .split("\n")
      .map((dir) => resolveSymlinks(resolve(root, dir)));
  } catch {
    return [];
  }
}

/** Writes are limited to the project and temporary or cache folders. Weldon state, and Git unless committing, stay read-only. Network stays on this machine unless allowed. */
export function sandboxProfile(
  root: string,
  { allowGit = false, allowNetwork = false, readOnly = false, home = homedir() } = {},
): string {
  const base = resolveSymlinks(root);
  const writable = [
    base,
    resolveSymlinks(tmpdir()),
    "/private/tmp",
    "/dev",
    join(resolveSymlinks(home), ".npm"),
    join(resolveSymlinks(home), ".cache"),
  ];
  const readOnlyPaths = [join(base, ".weldon"), join(resolveSymlinks(home), ".weldon")];
  const git = [join(base, ".git"), ...gitDirs(base)];
  // Denied explicitly, because the project may sit inside a writable folder.
  if (readOnly) readOnlyPaths.push(base);
  if (allowGit) writable.push(...git);
  else readOnlyPaths.push(...git);
  // Renaming the project or a parent folder would move protected paths out of reach of the rules.
  const unrenamablePaths = [base];
  while (dirname(unrenamablePaths.at(-1)!) !== unrenamablePaths.at(-1))
    unrenamablePaths.push(dirname(unrenamablePaths.at(-1)!));
  const rule = (kind: string, path: string) => `(${kind} ${JSON.stringify(path)})`;
  // What a command prints reaches the model, so credentials are not readable. Commits may need keys to sign.
  const credentials = [
    ".aws",
    ".config/gh",
    ".netrc",
    ".git-credentials",
    ...(allowGit ? [] : [".ssh", ".gnupg"]),
  ];
  const secrets = credentials.map((p) => rule("subpath", join(resolveSymlinks(home), p))).join(" ");
  const envFiles = String.raw`(regex #"/\.env(\.[^/]*)?$")`;
  // Tests need localhost servers, and some tools talk over sockets of their own. Other sockets, such as Docker's, stay closed.
  const sockets = writable.map((p) => rule("subpath", p)).join(" ");
  const offline = [
    "(deny network*)",
    '(allow network-bind network-inbound (local ip "localhost:*"))',
    '(allow network-outbound (remote ip "localhost:*"))',
    `(allow network-bind network-inbound network-outbound ${sockets})`,
  ];
  return [
    "(version 1)",
    "(allow default)",
    ...(allowNetwork ? [] : offline),
    "(deny file-write*)",
    `(allow file-write* ${writable.map((p) => rule("subpath", p)).join(" ")})`,
    `(deny file-write* ${readOnlyPaths.map((p) => rule("subpath", p)).join(" ")} ${unrenamablePaths.map((p) => rule("literal", p)).join(" ")})`,
    // Commands do not receive the keys, so they must not read them from disk either.
    `(deny file-read* ${rule("literal", join(resolveSymlinks(home), ".weldon", ".env"))})`,
    `(deny file-read-data ${secrets} ${envFiles})`,
    // Under another name they would be readable.
    `(deny file-write-unlink ${secrets} ${envFiles})`,
    `(deny file-link ${envFiles})`,
    // Ways of asking an unsandboxed process to act.
    "(deny appleevent-send)",
    "(deny lsopen)",
    '(deny process-exec (literal "/bin/launchctl"))',
  ].join("\n");
}

/** Wraps a command so that it runs under the sandbox profile. */
export function sandboxCommand(
  root: string,
  argv: string[],
  options?: Parameters<typeof sandboxProfile>[1],
): string[] {
  return ["/usr/bin/sandbox-exec", "-p", sandboxProfile(root, options), ...argv];
}

/** Credentials are not passed to commands the model writes. */
export function commandEnv(env = process.env): NodeJS.ProcessEnv {
  // NODE_TEST_CONTEXT would make a nested `node --test` exit 0 even when tests fail.
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^NODE_TEST_CONTEXT$/i.test(name),
    ),
  );
}

const OUTPUT_LIMIT = 30_000;

export function run(
  argv: string[],
  cwd: string,
  signal?: AbortSignal,
  timeoutMs = 120_000,
): Promise<RunResult> {
  return new Promise((done, fail) => {
    // Own process group, so background children are killed with the command.
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd,
      env: commandEnv(),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let stopped = "";
    let truncated = false;
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.length <= OUTPUT_LIMIT) return;
      truncated = true;
      output = output.slice(-OUTPUT_LIMIT);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const kill = (reason = "") => {
      stopped ||= reason;
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => kill("Timed out"), timeoutMs);
    const abort = () => kill("Cancelled by the user");
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.on("exit", () => kill());
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      // Said first, so the model does not take the end for the whole.
      if (truncated) output = `[Truncated: only the last ${OUTPUT_LIMIT} characters are shown]\n${output}`;
      done({ code: stopped ? 1 : (code ?? 1), output: stopped ? `${output}\n${stopped}` : output });
    });
  });
}
