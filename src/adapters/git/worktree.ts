// One Git worktree and branch per task, and its delivery once accepted. Run by the harness, never by the model.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { Isolation } from "../../core/ports.ts";
import { isClosed, type Task } from "../../core/task/task.ts";
import { activeTask, type Workspace } from "../../core/workspace.ts";
import { git, succeeds } from "./exec.ts";
import { openPullRequest, remoteOf } from "./pull-request.ts";

/** Where the project and the task's copy of it live. `folder` mirrors `main` inside the worktree. */
function locate(main: string, id: string): { tree: string; folder: string } {
  const top = realpathSync(git(main, "rev-parse", "--show-toplevel"));
  const tree = join(dirname(top), `${basename(top)}.worktrees`, id);
  return { tree, folder: join(tree, relative(top, realpathSync(main))) };
}

function branchName(task: Task): string {
  const slug = task.meta.title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  // A reopened task that was delivered needs a branch of its own.
  const again = task.meta.reopened ? `-r${task.meta.reopened.times}` : "";
  return `weldon/${task.meta.id}-${slug.slice(0, 40).replace(/-$/, "")}${again}`;
}

export function isolation(workspace: Workspace, main: string, mode: "pr" | "local"): Isolation {
  const projectBaseline = workspace.baseline;
  const baselines = new Map<string, Set<string>>();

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
      workspace.baseline = baselines.get(workspace.root) ?? new Set();
    } else {
      workspace.root = main;
      workspace.baseline = projectBaseline;
    }
  };

  /** Removes the worktree unless it holds uncommitted work. The branch always stays. */
  const release = (id: string) => {
    const { tree, folder } = locate(main, id);
    const ignored = baselines.get(folder);
    if (workspace.root === folder) {
      workspace.root = main;
      workspace.baseline = projectBaseline;
    }
    if (!existsSync(tree)) return "";
    const pending = workspace.repository.dirtyFiles(tree).filter((file) => !ignored?.has(file));
    if (pending.length) return `\nKept ${tree}: it has uncommitted changes (${pending.join(", ")}).`;
    git(main, "worktree", "remove", "--force", tree);
    return "\nRemoved the worktree.";
  };
  workspace.worktrees = { sync, release };

  /** Prepares a new worktree with the project's setup command. */
  const prepare = async (folder: string, command: string, signal?: AbortSignal) => {
    const { code, output } = await workspace.runner.run({
      argv: ["/bin/bash", "-c", command], cwd: folder, signal, timeoutMs: 600_000, question: `Run without sandbox?\n${command}`, action: "setup",
    });
    if (code !== 0) throw new Error(`Setup "${command}" failed in ${folder}\n${output.slice(-2000)}`);
    // What the setup leaves behind is not the task's work.
    baselines.set(folder, new Set(workspace.repository.dirtyFiles(folder)));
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
    if (fresh && setup) await prepare(folder, setup, signal);
    return `Working on branch ${task.meta.branch} in ${folder}`;
  };

  const deliver = (id: string) => {
    const task = workspace.registry.load(id);
    const { branch, base, title } = task.meta;
    if (!branch) return "";
    const remote = mode === "pr" ? remoteOf(main) : undefined;
    if (!remote) {
      const why = mode === "pr" ? "There is no Git remote, so nothing was pushed. " : "";
      return `${why}The work is in branch ${branch}: git merge ${branch}${release(id)}`;
    }
    try {
      const url = openPullRequest(main, remote, { branch, base, title, body: `Weldon task ${id}.` });
      workspace.registry.save({ ...task, meta: { ...task.meta, pr: url } });
      return `Pull request: ${url}${release(id)}`;
    } catch (error) {
      const detail = String((error as { stderr?: Buffer }).stderr ?? (error as Error).message).trim();
      return `Could not publish ${branch}: ${detail}\nThe worktree is kept in ${locate(main, id).tree}. Retry with: git push -u ${remote} ${branch} && gh pr create --head ${branch}`;
    }
  };

  return { sync, isolate, deliver, deliveryLabel: mode === "pr" ? "Accept, push and open a PR" : "Accept and keep the branch" };
}
