import { attr } from "../../ports/telemetry.ts";
import type { Workspace } from "../workflow/workspace.ts";
import { describePullRequest } from "./describe-pull-request.ts";

/** Delivers an accepted task, retaining its worktree if publishing fails. */
export function deliverTask(
  id: string,
  {
    workspace,
    main,
    mode,
    getRemote,
    worktreePaths,
    realMain,
    secrets,
    openPullRequest,
    removeWorktree,
  }: {
    workspace: Workspace;
    main: string;
    mode: "pr" | "local";
    getRemote: () => string | undefined;
    worktreePaths: (id: string) => { tree: string; folder: string };
    realMain: () => string;
    secrets: () => string[];
    openPullRequest: (
      remote: string,
      request: { branch: string; base?: string; title: string; body: string },
    ) => string;
    removeWorktree: (id: string) => string;
  },
): string {
  const task = workspace.registry.load(id);
  const { branch, base } = task.meta;
  if (!branch) return "";
  const remote = mode === "pr" ? getRemote() : undefined;
  const report = (published: boolean, url?: string) =>
    workspace.telemetry?.start(
      "task",
      "task delivery",
    )({
      failed: mode === "pr" && !!remote && !published,
      attributes: {
        [attr.taskId]: id,
        [attr.deliveryMode]: mode,
        [attr.deliveryPublished]: published,
        [attr.branch]: branch,
        ...(url && /\/(\d+)$/.test(url) && { [attr.changeId]: url.match(/(\d+)$/)![1]! }),
      },
    });
  if (!remote) {
    const why = mode === "pr" ? "There is no Git remote, so nothing was pushed. " : "";
    report(false);
    return `${why}The work is in branch ${branch}: git merge ${branch}${removeWorktree(id)}`;
  }
  try {
    const { tree, folder } = worktreePaths(id);
    const description = describePullRequest(task, {
      folders: [folder, tree, main, realMain()],
      secrets: secrets(),
    });
    const url = openPullRequest(remote, { branch, base, ...description });
    workspace.registry.save({ ...task, meta: { ...task.meta, pr: url } });
    report(true, url);
    return `Pull request: ${url}${removeWorktree(id)}`;
  } catch (error) {
    report(false);
    const detail = String((error as { stderr?: Buffer }).stderr ?? (error as Error).message).trim();
    return `Could not publish ${branch}: ${detail}\nThe worktree is kept in ${worktreePaths(id).tree}. Retry with: git push -u ${remote} ${branch} && gh pr create --head ${branch}`;
  }
}
