// One Git worktree and branch per task, and its delivery once accepted. Run by the harness, never by the model.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { Isolation } from "../../../ports/machine.ts";
import { isClosed, type Task } from "../../../domain/task/task.ts";
import { describePullRequest } from "../../../application/pull-request-description.ts";
import { allowsNetwork } from "../../../domain/workflow/methodology.ts";
import { activeTask, type Workspace } from "../../../application/workspace.ts";
import { git, succeeds } from "./exec.ts";
import { openPullRequest, remoteOf } from "./pull-request.ts";

/** Where the project and the task's copy of it live. `folder` mirrors `main` inside the worktree. */
function locate(main: string, id: string): { tree: string; folder: string } {
  const top = realpathSync(git(main, "rev-parse", "--show-toplevel"));
  const tree = join(dirname(top), `${basename(top)}.worktrees`, id);
  return { tree, folder: join(tree, relative(top, realpathSync(main))) };
}

/**
 * Where the files left by the setup are listed. Git's own folder for the worktree: it outlives a restart, goes away
 * with the worktree, never shows as a change and sandboxed commands cannot write it.
 */
const leftoversFile = (folder: string) => join(resolve(folder, git(folder, "rev-parse", "--git-dir")), "weldon-setup.json");

function leftovers(folder: string): Set<string> {
  const path = leftoversFile(folder);
  return new Set<string>(existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : []);
}

function branchName(task: Task): string {
  const slug = task.meta.title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  // A reopened task that was delivered needs a branch of its own.
  const again = task.meta.reopened ? `-r${task.meta.reopened.times}` : "";
  return `weldon/${task.meta.id}-${slug.slice(0, 40).replace(/-$/, "")}${again}`;
}

/** Keys loaded in the environment, which must never reach a pull request. */
function secretValues(): string[] {
  return Object.entries(process.env).flatMap(([name, value]) => (/KEY|TOKEN|SECRET|PASSW|CREDENTIAL/i.test(name) && value && value.length >= 8 ? [value] : []));
}

export function isolation(workspace: Workspace, main: string, mode: "pr" | "local"): Isolation {
  const projectBaseline = workspace.baseline;

  const attach = (task: Task) => {
    const { tree, folder } = locate(main, task.meta.id);
    const branch = task.meta.branch!;
    if (!existsSync(tree)) {
      git(main, "worktree", "prune");
      const exists = succeeds(main, "rev-parse", "--verify", `refs/heads/${branch}`);
      git(main, "worktree", "add", ...(exists ? [tree, branch] : ["-b", branch, tree, "HEAD"]));
    }
    return folder;
  };

  const sync = () => {
    const task = activeTask(workspace);
    const status = task?.meta.status;
    // In definition a missing worktree is left for `isolate`, which also runs the setup.
    const wanted = task?.meta.branch && !isClosed(status!) && (status === "in_progress" || status === "verify" || existsSync(locate(main, task.meta.id).tree));
    if (wanted) {
      workspace.root = attach(task);
      workspace.baseline = leftovers(workspace.root);
    } else {
      workspace.root = main;
      workspace.baseline = projectBaseline;
    }
  };

  /** Removes the worktree unless it holds uncommitted work. The branch always stays. */
  const release = (id: string) => {
    const { tree, folder } = locate(main, id);
    if (workspace.root === folder) {
      workspace.root = main;
      workspace.baseline = projectBaseline;
    }
    if (!existsSync(tree)) return "";
    const ignored = leftovers(folder);
    const pending = workspace.repository.dirtyFiles(tree).filter((file) => !ignored.has(file));
    if (pending.length) return `\nKept ${tree}: it has uncommitted changes (${pending.join(", ")}).`;
    git(main, "worktree", "remove", "--force", tree);
    return "\nRemoved the worktree.";
  };
  workspace.worktrees = { sync, release };

  /** Prepares a new worktree with the project's setup command. */
  const prepare = async (folder: string, command: string, allowNetwork: boolean, signal?: AbortSignal) => {
    const { code, output } = await workspace.runner.run({
      argv: ["/bin/bash", "-c", command], cwd: folder, signal, timeoutMs: 600_000, question: `Run without sandbox?\n${command}`, action: "setup", allowNetwork,
    });
    if (code !== 0) {
      const hint = allowNetwork ? "" : "\nIt ran without network. To allow it, set `network: all` in the methodology.";
      throw new Error(`Setup "${command}" failed in ${folder}\n${output.slice(-2000)}${hint}`);
    }
    // What the setup leaves behind is not the task's work.
    writeFileSync(leftoversFile(folder), JSON.stringify(workspace.repository.dirtyFiles(folder)));
    sync();
  };

  const isolate = async (id: string, signal?: AbortSignal) => {
    const task = workspace.registry.load(id);
    if (!task.meta.branch) {
      const base = git(main, "branch", "--show-current");
      task.meta.branch = branchName(task);
      if (base) task.meta.base = base;
    }
    const fresh = !existsSync(locate(main, id).tree);
    const folder = attach(task);
    workspace.registry.save(task);
    sync();
    const { setup } = workspace.methodology;
    const untouched = task.meta.commits.length === (task.meta.reopened?.commits ?? 0);
    if (fresh && setup) await prepare(folder, setup, allowsNetwork(workspace.methodology, untouched), signal);
    return `Working on branch ${task.meta.branch} in ${folder}`;
  };

  const deliver = (id: string) => {
    const task = workspace.registry.load(id);
    const { branch, base } = task.meta;
    if (!branch) return "";
    const remote = mode === "pr" ? remoteOf(main) : undefined;
    if (!remote) {
      const why = mode === "pr" ? "There is no Git remote, so nothing was pushed. " : "";
      return `${why}The work is in branch ${branch}: git merge ${branch}${release(id)}`;
    }
    try {
      const { tree, folder } = locate(main, id);
      const description = describePullRequest(task, { folders: [folder, tree, main, realpathSync(main)], secrets: secretValues() });
      const url = openPullRequest(main, remote, { branch, base, ...description });
      workspace.registry.save({ ...task, meta: { ...task.meta, pr: url } });
      return `Pull request: ${url}${release(id)}`;
    } catch (error) {
      const detail = String((error as { stderr?: Buffer }).stderr ?? (error as Error).message).trim();
      return `Could not publish ${branch}: ${detail}\nThe worktree is kept in ${locate(main, id).tree}. Retry with: git push -u ${remote} ${branch} && gh pr create --head ${branch}`;
    }
  };

  return { sync, isolate, deliver, deliveryLabel: mode === "pr" ? "Accept, push and open a PR" : "Accept and keep the branch" };
}
