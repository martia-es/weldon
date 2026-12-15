// `weldon sandbox`: look at, enter and clear the containers Weldon keeps for the tasks of this project.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { auditFolder } from "../../out/container/audit.ts";
import { containerName, containerState, startContainer, WORK } from "../../out/container/container.ts";
import { findEngine } from "../../out/container/engine.ts";
import {
  exportContainer,
  listCaches,
  listSandboxes,
  removeContainer,
  removeImage,
} from "../../out/container/sandboxes.ts";

export const SANDBOX_USAGE = `Usage:
  weldon sandbox list                list the containers of this project
  weldon sandbox shell <T-0001>      open a shell inside the container of a task
  weldon sandbox log <T-0001>        what was run and edited in it
  weldon sandbox export <T-0001> [file]  save its whole filesystem as a tar file
  weldon sandbox rm <T-0001>         remove the container (the audit stays)
  weldon sandbox prune [--yes]       remove stopped containers and cached setups`;

/** Runs `weldon sandbox <action>` and returns the exit code. */
export function runSandboxCommand(args: string[], project: string, audit = auditFolder(project)): number {
  const [action, id, file] = args;
  const engine = findEngine();
  if (!engine) {
    console.error("Docker or Podman must be installed and running.");
    return 1;
  }
  const needsId = () => {
    if (id && /^T-\d+$/.test(id)) return containerName(project, id);
    console.error(`Give a task id, like T-0001.\n${SANDBOX_USAGE}`);
    return undefined;
  };

  if (action === "list") {
    const sandboxes = listSandboxes(engine, project);
    if (sandboxes.length === 0) console.log("No containers for this project.");
    for (const { task, state, created, name } of sandboxes)
      console.log(`${task.padEnd(8)} ${state.padEnd(9)} ${created.slice(0, 19)}  ${name}`);
    const caches = listCaches(engine, project);
    if (caches.length) console.log(`\n${caches.length} cached setup(s). Audit: ${audit}`);
    return 0;
  }

  if (action === "prune") {
    const stopped = listSandboxes(engine, project).filter((sandbox) => sandbox.state !== "running");
    const caches = listCaches(engine, project);
    if (args.includes("--yes")) {
      for (const { name } of stopped) removeContainer(engine, name);
      for (const tag of caches) removeImage(engine, tag);
    } else {
      for (const { name } of stopped) console.log(`container ${name}`);
      for (const tag of caches) console.log(`cache     ${tag}`);
      console.log(
        stopped.length + caches.length
          ? "\nNothing removed. Add --yes to remove them."
          : "Nothing to remove.",
      );
      return 0;
    }
    console.log(`Removed ${stopped.length} container(s) and ${caches.length} cache(s). The audit was kept.`);
    return 0;
  }

  const name = needsId();
  if (!name) return 1;
  if (action === "log") {
    const path = join(audit, id!, "commands.jsonl");
    if (!existsSync(path)) {
      console.error(`No audit for ${id}.`);
      return 1;
    }
    for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
      const entry = JSON.parse(line);
      const what =
        entry.type === "edit"
          ? `edit ${entry.path} ${entry.error ?? ""}`
          : `${entry.exit_code} ${entry.argv}`;
      console.log(`${String(entry.at).slice(11, 19)} ${what.trim()}`);
    }
    return 0;
  }

  const state = containerState(engine, name);
  if (state === "missing") {
    console.error(`There is no container for ${id}.`);
    return 1;
  }
  if (action === "rm") {
    removeContainer(engine, name);
    console.log(`Removed ${name}. The audit in ${join(audit, id!)} was kept.`);
    return 0;
  }
  if (action === "export") {
    const target = file ?? join(audit, id!, "container.tar");
    exportContainer(engine, name, target);
    console.log(`Saved ${target}`);
    return 0;
  }
  if (action === "shell") {
    if (state === "stopped") startContainer(engine, name);
    console.log("Inside the container. What you do here is not recorded in the audit.");
    return spawnSync(engine.cmd, ["exec", "-it", "-w", WORK, name, "bash"], { stdio: "inherit" }).status ?? 1;
  }
  console.error(SANDBOX_USAGE);
  return 1;
}
