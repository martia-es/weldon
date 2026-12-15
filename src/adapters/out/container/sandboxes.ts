// The containers and caches Weldon keeps for a project, for the user to inspect and clear.
import { realpathSync } from "node:fs";
import { type Engine, succeed } from "./engine.ts";

export interface Sandbox {
  name: string;
  task: string;
  state: string;
  created: string;
}

const own = (project: string) => `label=weldon.project=${realpathSync(project)}`;

export function listSandboxes(engine: Engine, project: string): Sandbox[] {
  const out = succeed(
    engine.call([
      ...["ps", "-a", "--filter", own(project), "--format"],
      '{{.Names}}\t{{index .Labels "weldon.task"}}\t{{.State}}\t{{.CreatedAt}}',
    ]),
    "Listing containers",
  );
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name = "", task = "", state = "", created = ""] = line.split("\t");
      return { name, task, state, created };
    })
    .sort((a, b) => a.task.localeCompare(b.task));
}

/** Images that hold the result of a setup. */
export function listCaches(engine: Engine, project: string): string[] {
  const out = succeed(
    engine.call(["images", "--filter", own(project), "--format", "{{.Repository}}:{{.Tag}}"]),
    "Listing caches",
  );
  return out
    .split("\n")
    .filter((tag) => tag.startsWith("weldon-cache:") || tag.startsWith("localhost/weldon-cache:"));
}

export const removeContainer = (engine: Engine, name: string) =>
  succeed(engine.call(["rm", "-f", name]), `Removing ${name}`);

export const removeImage = (engine: Engine, tag: string) =>
  succeed(engine.call(["rmi", tag]), `Removing ${tag}`);

/** The whole filesystem of the container as a tar file. It can be large. */
export const exportContainer = (engine: Engine, name: string, file: string) =>
  succeed(engine.call(["export", "-o", file, name]), "Exporting the container");
