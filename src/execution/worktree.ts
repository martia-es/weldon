// One Git worktree and branch per task, and its delivery once accepted. Run by the harness, never by the model.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { dirtyFiles } from "./code-tools.ts";
import { hasSandbox, run, sandboxCommand } from "./sandbox.ts";
import { isClosed, type Task } from "../core/task/task.ts";
import { activeTask, type Workspace } from "../core/workspace.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

function succeeds(cwd: string, ...args: string[]): boolean {
  try {
    git(cwd, ...args);
    return true;
  } catch {
    return false;
  }
}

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

export interface Isolation {
  /** Points the workspace at the worktree of the active task, or back at the project. */
  sync(): void;
  /** Creates the worktree of a task that is about to be built. */
  isolate(id: string, signal?: AbortSignal): Promise<string>;
  deliveryLabel: string;
  /** Publishes the branch and removes the worktree. Returns what happened. */
  deliver(id: string): string;
}

export function isolation(workspace: Workspace, main: string, mode: "pr" | "local"): Isolation {
  const projectBaseline = workspace.baseline;
  const baselines = new Map<string, Set<string>>();
  workspace.isolated = true;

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
    const pending = dirtyFiles(tree).filter((file) => !ignored?.has(file));
    if (pending.length) return `\nKept ${tree}: it has uncommitted changes (${pending.join(", ")}).`;
    git(main, "worktree", "remove", "--force", tree);
    return "\nRemoved the worktree.";
  };
  workspace.sync = sync;
  workspace.release = release;

  return {
    sync,
    async isolate(id, signal) {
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
      if (fresh && setup) {
        let argv = ["/bin/bash", "-c", setup];
        if (hasSandbox()) argv = sandboxCommand(folder, argv);
        else if (!(await workspace.confirm?.(`Run without sandbox?\n${setup}`))) throw new Error("The user did not allow the setup");
        const { code, output } = await run(argv, folder, signal, 600_000);
        if (code !== 0) throw new Error(`Setup "${setup}" failed in ${folder}\n${output.slice(-2000)}`);
        // What the setup leaves behind is not the task's work.
        baselines.set(folder, new Set(dirtyFiles(folder)));
        sync();
      }
      return `Working on branch ${task.meta.branch} in ${folder}`;
    },
    deliveryLabel: mode === "pr" ? "Accept, push and open a PR" : "Accept and keep the branch",
    deliver(id) {
      const task = workspace.registry.load(id);
      const { branch, base } = task.meta;
      if (!branch) return "";
      const { tree } = locate(main, id);
      const remove = () => release(id);
      if (mode === "local" || !git(main, "remote")) {
        const why = mode === "pr" ? "There is no Git remote, so nothing was pushed. " : "";
        return `${why}The work is in branch ${branch}: git merge ${branch}${remove()}`;
      }
      const remote = git(main, "remote").split("\n").includes("origin") ? "origin" : git(main, "remote").split("\n")[0]!;
      try {
        // Hooks could run code the agent wrote, outside the sandbox. The checks already ran.
        git(main, "push", "--no-verify", "-u", remote, branch);
        const published = base && succeeds(main, "rev-parse", "--verify", `refs/remotes/${remote}/${base}`);
        const url = execFileSync(
          "gh",
          ["pr", "create", "--head", branch, ...(published ? ["--base", base] : []), "--title", task.meta.title, "--body", `Weldon task ${id}.`],
          { cwd: main, stdio: ["ignore", "pipe", "pipe"] },
        ).toString().trim();
        workspace.registry.save({ ...task, meta: { ...task.meta, pr: url } });
        return `Pull request: ${url}${remove()}`;
      } catch (error) {
        const detail = String((error as { stderr?: Buffer }).stderr ?? (error as Error).message).trim();
        return `Could not publish ${branch}: ${detail}\nThe worktree is kept in ${tree}. Retry with: git push -u ${remote} ${branch} && gh pr create --head ${branch}`;
      }
    },
  };
}
