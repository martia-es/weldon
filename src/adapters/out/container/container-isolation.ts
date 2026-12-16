// One container and branch per task, and its delivery once accepted. Run by the harness, never by the model.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliverTask } from "../../../application/git/deliver-task.ts";
import { startTaskWorktree } from "../../../application/git/start-task-worktree.ts";
import { activeTask, type Workspace } from "../../../application/workflow/workspace.ts";
import { isClosed, isFileAllowed, isTaskPath, type Task, writeScope } from "../../../domain/task/task.ts";
import type { Isolation } from "../../../ports/task-worktrees.ts";
import { attr } from "../../../ports/telemetry.ts";
import { git, succeeds } from "../git/exec.ts";
import { openPullRequest, remoteOf } from "../git/pull-request.ts";
import { auditedFiles, auditedRunner, auditFolder, recorder } from "./audit.ts";
import { cacheKey, cacheTag, hasImage, saveCache } from "./cache.ts";
import {
  baseOf,
  containerName,
  containerState,
  createContainer,
  inside,
  startContainer,
  stopContainer,
  WORK,
} from "./container.ts";
import { containerFiles } from "./container-files.ts";
import { containerRepository, uncommittedInContainer } from "./container-repository.ts";
import { containerRunner } from "./container-runner.ts";
import { type Engine, findEngine, succeed } from "./engine.ts";
import { buildImage } from "./image.ts";

/** Where the files left by the setup are listed. Inside Git's own folder, so they never show as a change. */
const LEFTOVERS = `${WORK}/.git/weldon-setup.json`;

export function createContainerIsolation(
  workspace: Workspace,
  main: string,
  mode: "pr" | "local",
  { engine = findEngine(), audit = auditFolder(main) }: { engine?: Engine; audit?: string } = {},
): Isolation {
  if (!engine) throw new Error("`sandbox: container` needs Docker or Podman installed and running");
  const docker = engine;
  const host = { runner: workspace.runner, repository: workspace.repository, files: workspace.files };
  const hostChanges = workspace.preexistingChanges;
  let using: string | undefined;
  /** Containers started from a cached setup, and the cache to save for those that ran it. */
  const fromCache = new Set<string>();
  const toCache = new Map<string, string>();

  const leftovers = (name: string): Set<string> => {
    const result = docker.call(["exec", name, "cat", LEFTOVERS]);
    return new Set<string>(result.code === 0 ? JSON.parse(result.stdout) : []);
  };

  /** Tells the telemetry what happened to a container, so a backend can list the sandboxes and what became of each. */
  const report = (
    event: "created" | "started" | "stopped" | "kept",
    name: string,
    taskId: string,
    more = {},
  ) =>
    workspace.telemetry?.start(
      "task",
      `sandbox ${event}`,
    )({
      attributes: {
        [attr.sandboxEvent]: event,
        [attr.sandboxKind]: "container",
        [attr.containerName]: name,
        [attr.taskId]: taskId,
        ...more,
      },
    });

  const useHost = () => {
    Object.assign(workspace, host, { root: main, preexistingChanges: hostChanges });
    workspace.sandboxName = undefined;
    using = undefined;
  };

  const useContainer = (id: string) => {
    if (using === id) return;
    const name = containerName(main, id);
    const record = recorder(join(audit, id));
    const runner = auditedRunner(containerRunner(docker, name), record);
    workspace.runner = runner;
    workspace.repository = containerRepository(docker, name, runner);
    workspace.files = auditedFiles(containerFiles(docker, name), record);
    workspace.root = WORK;
    workspace.sandboxName = name;
    workspace.preexistingChanges = leftovers(name);
    using = id;
  };

  /** Creates the container with a copy of the project's last commit, or of the task's branch if it exists. */
  const create = (task: Task, name: string) => {
    const branch = task.meta.branch!;
    const hasBranch = succeeds(main, "rev-parse", "--verify", `refs/heads/${branch}`);
    const base = hasBranch
      ? git(main, "merge-base", "HEAD", `refs/heads/${branch}`)
      : git(main, "rev-parse", "HEAD");
    const temporary = mkdtempSync(join(tmpdir(), "weldon-seed-"));
    try {
      const bundle = join(temporary, "in.bundle");
      git(main, "bundle", "create", bundle, "HEAD", ...(hasBranch ? [`refs/heads/${branch}`] : []));
      const image = buildImage(docker, main);
      // A branch that already has work may have changed the dependencies.
      const tag =
        workspace.methodology.setup && workspace.methodology.cache !== false && !hasBranch
          ? cacheTag(cacheKey(docker, main, image, workspace.methodology.setup, base))
          : undefined;
      const cached = tag !== undefined && hasImage(docker, tag);
      const containerId = createContainer(docker, name, cached ? tag : image, {
        base,
        project: main,
        task: task.meta.id,
      });
      report("created", name, task.meta.id, {
        [attr.containerId]: containerId,
        [attr.containerImage]: cached ? tag : image,
        [attr.sandboxCached]: cached,
      });
      succeed(docker.call(["cp", bundle, `${name}:/tmp/in.bundle`]), "Copying the project");
      if (cached) {
        fromCache.add(task.meta.id);
        // What the setup left (dependencies) stays; the code is the one of this task.
        const git = (...args: string[]) => inside(docker, name, ["git", ...args]);
        git("checkout", "-q", "--detach");
        git("fetch", "-q", "/tmp/in.bundle", "HEAD");
        git("checkout", "-q", "-f", "--detach", "FETCH_HEAD");
        inside(docker, name, [
          "sh",
          "-c",
          "git for-each-ref --format='%(refname:short)' refs/heads | xargs -r -n1 git branch -D",
        ]);
        git("checkout", "-q", "-b", branch);
        inside(docker, name, ["rm", "-f", "/tmp/in.bundle"]);
      } else {
        if (tag) toCache.set(task.meta.id, tag);
        inside(docker, name, ["git", "clone", "-q", "/tmp/in.bundle", WORK]);
        inside(docker, name, ["git", "checkout", "-q", ...(hasBranch ? [branch] : ["-b", branch])]);
      }
      if (!cached) {
        // Commits need an author; nothing else of the user's Git configuration goes in.
        const who = (key: string, fallback: string) => {
          try {
            return git(main, "config", key) || fallback;
          } catch {
            return fallback;
          }
        };
        inside(docker, name, ["git", "config", "user.name", who("user.name", "Weldon")]);
        inside(docker, name, ["git", "config", "user.email", who("user.email", "weldon@localhost")]);
        // Nothing to push to from inside, and no path of this machine left behind.
        inside(docker, name, ["git", "remote", "remove", "origin"]);
        inside(docker, name, ["rm", "-f", "/tmp/in.bundle"]);
      }
    } catch (error) {
      docker.call(["rm", "-f", name]);
      throw error;
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  };

  const ensureContainer = (task: Task): string => {
    const name = containerName(main, task.meta.id);
    const state = containerState(docker, name);
    if (state === "stopped") {
      startContainer(docker, name);
      report("started", name, task.meta.id);
    }
    if (state === "missing") create(task, name);
    return WORK;
  };

  const switchToActiveTaskFolder = () => {
    const task = activeTask(workspace);
    const status = task?.meta.status;
    const wanted =
      task?.meta.branch &&
      !isClosed(status!) &&
      (status === "in_progress" ||
        status === "verify" ||
        containerState(docker, containerName(main, task.meta.id)) !== "missing");
    if (wanted) {
      ensureContainer(task);
      useContainer(task.meta.id);
    } else useHost();
  };

  /** Stops the container, which is kept for inspection, unless it holds uncommitted work. */
  const removeWorktree = (id: string) => {
    const name = containerName(main, id);
    if (containerState(docker, name) === "missing") return "";
    if (using === id) useHost();
    if (containerState(docker, name) === "stopped") startContainer(docker, name);
    const ignored = leftovers(name);
    const pending = uncommittedInContainer(docker, name, WORK).filter((file) => !ignored.has(file));
    if (pending.length) {
      report("kept", name, id, { [attr.changeFiles]: pending });
      return `\nKept container ${name} running: it has uncommitted changes (${pending.join(", ")}).`;
    }
    stopContainer(docker, name);
    report("stopped", name, id);
    return `\nThe container ${name} was stopped and is kept: weldon sandbox shell ${id}`;
  };
  workspace.worktrees = { switchToActiveTaskFolder, removeWorktree };

  const prepare = async (folder: string, command: string, allowNetwork: boolean, signal?: AbortSignal) => {
    const id = workspace.activeTaskId!;
    // Already prepared by an earlier task with the same dependencies.
    if (fromCache.delete(id)) {
      using = undefined;
      switchToActiveTaskFolder();
      return;
    }
    const { code, output } = await workspace.runner.run({
      argv: ["/bin/bash", "-c", command],
      cwd: folder,
      signal,
      timeoutMs: 600_000,
      question: "",
      action: "setup",
      allowNetwork,
    });
    if (code !== 0) {
      const hint = allowNetwork
        ? ""
        : "\nIt ran without network. To allow it, set `network: all` in the methodology.";
      throw new Error(`Setup "${command}" failed in the container\n${output.slice(-2000)}${hint}`);
    }
    const name = containerName(main, workspace.activeTaskId!);
    inside(
      docker,
      name,
      ["sh", "-c", `cat > ${LEFTOVERS}`],
      JSON.stringify(workspace.repository.uncommittedFiles(folder)),
    );
    const cache = toCache.get(id);
    if (cache) saveCache(docker, name, cache, main);
    toCache.delete(id);
    using = undefined;
    switchToActiveTaskFolder();
  };

  const createWorktree = (id: string, signal?: AbortSignal) =>
    startTaskWorktree(id, signal, {
      workspace,
      currentBranch: () => git(main, "branch", "--show-current"),
      isFresh: (taskId) => containerState(docker, containerName(main, taskId)) === "missing",
      ensureWorktree: ensureContainer,
      switchToActiveTaskFolder,
      prepare,
    });

  /** Brings the commits out and onto the task's branch, after checking them here, where the agent cannot change it. */
  const importCommits = (task: Task): string | undefined => {
    const { id, branch } = task.meta;
    const name = containerName(main, id);
    if (containerState(docker, name) === "stopped") startContainer(docker, name);
    const folder = join(audit, id);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    inside(docker, name, ["git", "bundle", "create", "/tmp/out.bundle", `refs/heads/${branch}`]);
    const bundle = join(folder, "changes.bundle");
    succeed(docker.call(["cp", `${name}:/tmp/out.bundle`, bundle]), "Copying the commits");
    const info = {
      container: name,
      engine: docker.cmd,
      image: succeed(docker.call(["inspect", "-f", "{{.Image}}", name]), "Reading the container"),
      base: baseOf(docker, name),
    };
    writeFileSync(join(folder, "environment.json"), `${JSON.stringify(info, null, 2)}\n`);
    writeFileSync(join(folder, "files.txt"), docker.call(["diff", name]).stdout);

    const incoming = `refs/weldon/incoming/${id}`;
    git(main, "fetch", "-q", bundle, `+refs/heads/${branch}:${incoming}`);
    try {
      const raw = git(main, "diff", "--raw", "-z", "--no-renames", info.base, incoming).split("\0");
      const scope = writeScope(task);
      const outside = raw
        .filter((_, i) => i % 2 === 1)
        .filter(
          (file) =>
            !isFileAllowed(scope, file) ||
            isTaskPath(file) ||
            file.split("/").some((part) => [".git", ".weldon"].includes(part.toLowerCase())),
        );
      if (outside.length)
        return `The commits were not taken out of the container: they change files outside the task (${outside.join(", ")}). They are in ${bundle}`;
      const tip = git(main, "rev-parse", incoming);
      const old = succeeds(main, "rev-parse", "--verify", `refs/heads/${branch}`)
        ? git(main, "rev-parse", `refs/heads/${branch}`)
        : undefined;
      if (old && old !== tip && !succeeds(main, "merge-base", "--is-ancestor", old, tip))
        return `Branch ${branch} changed in this project since the container started; the commits are in ${bundle}`;
      git(main, "update-ref", `refs/heads/${branch}`, tip);
    } finally {
      succeeds(main, "update-ref", "-d", incoming);
    }
    return undefined;
  };

  const deliver = (id: string) => {
    const task = workspace.registry.load(id);
    if (!task.meta.branch) return "";
    const rejected = importCommits(task);
    if (rejected) return rejected;
    return deliverTask(id, {
      workspace,
      main,
      mode,
      getRemote: () => remoteOf(main),
      worktreePaths: () => ({ tree: WORK, folder: WORK }),
      realMain: () => main,
      secrets: () => [],
      openPullRequest: (remote, request) => openPullRequest(main, remote, request),
      removeWorktree,
    });
  };

  return {
    switchToActiveTaskFolder,
    createWorktree,
    deliver,
    deliveryLabel: mode === "pr" ? "Accept, push and open a PR" : "Accept and keep the branch",
  };
}
