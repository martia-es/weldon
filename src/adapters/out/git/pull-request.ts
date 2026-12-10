import { createPullRequest } from "./create-pull-request.ts";

export { remoteOf } from "./get-remote.ts";

import { pushBranch } from "./push-branch.ts";

export interface PullRequest {
  branch: string;
  /** Branch the work started from, if known. */
  base?: string;
  title: string;
  body: string;
}

/** Pushes the branch and opens its pull request with `gh`. Returns the URL. */
export function openPullRequest(
  root: string,
  remote: string,
  { branch, base, title, body }: PullRequest,
): string {
  pushBranch(root, remote, branch);
  return createPullRequest(root, remote, { branch, base, title, body });
}
