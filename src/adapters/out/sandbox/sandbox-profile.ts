import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { TASKS_FOLDER } from "../../../domain/task/task.ts";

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
  const readOnlyPaths = [
    join(base, ".weldon"),
    join(base, TASKS_FOLDER),
    join(resolveSymlinks(home), ".weldon"),
  ];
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
