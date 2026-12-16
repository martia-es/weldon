// One container per task: created from the image, kept after the task, cut off from the network when asked.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { type Engine, succeed } from "./engine.ts";

/** Where the code lives inside the container. */
export const WORK = "/work";
const NETWORK = "weldon-net";

export const containerName = (project: string, taskId: string) =>
  `weldon-${createHash("sha1").update(realpathSync(project)).digest("hex").slice(0, 8)}-${taskId.toLowerCase()}`;

export function containerState(engine: Engine, name: string): "missing" | "running" | "stopped" {
  const result = engine.call(["inspect", "-f", "{{.State.Running}}", name]);
  if (result.code !== 0) return "missing";
  return result.stdout.trim() === "true" ? "running" : "stopped";
}

/** Without capabilities, privileges, keys or mounted folders, and with limits. Returns the container id. */
export function createContainer(
  engine: Engine,
  name: string,
  image: string,
  { base, project, task }: { base: string; project: string; task: string },
): string {
  if (engine.call(["network", "inspect", NETWORK]).code !== 0)
    succeed(engine.call(["network", "create", NETWORK]), "Creating the network");
  return succeed(
    engine.call([
      ...["run", "-d", "--name", name, "--network", NETWORK],
      ...["--label", `weldon.base=${base}`, "--label", `weldon.project=${realpathSync(project)}`],
      ...["--label", `weldon.task=${task}`],
      ...["--cap-drop", "ALL", "--security-opt", "no-new-privileges"],
      ...["--memory", "4g", "--cpus", "2", "--pids-limit", "1024"],
      ...[image, "tail", "-f", "/dev/null"],
    ]),
    "Creating the container",
  ).trim();
}

export const startContainer = (engine: Engine, name: string) =>
  succeed(engine.call(["start", name]), "Starting the container");

export const stopContainer = (engine: Engine, name: string) => engine.call(["stop", "-t", "1", name]);

/** Set by the harness when it created the container, so the agent cannot change it. */
export const baseOf = (engine: Engine, name: string) =>
  succeed(
    engine.call(["inspect", "-f", '{{index .Config.Labels "weldon.base"}}', name]),
    "Reading the container",
  );

/** Without the network the container has only its own loopback. Fails closed if it cannot be cut. */
export function setNetwork(engine: Engine, name: string, on: boolean): void {
  const networks = succeed(
    engine.call(["inspect", "-f", "{{json .NetworkSettings.Networks}}", name]),
    "Reading the container",
  );
  const connected = networks.includes(`"${NETWORK}"`);
  if (on === connected) return;
  succeed(
    engine.call(["network", on ? "connect" : "disconnect", NETWORK, name]),
    on ? "Connecting the container" : "Cutting the container off from the network",
  );
}

/** A command inside the container that must work. */
export const inside = (engine: Engine, name: string, argv: string[], input?: string, cwd = WORK): string =>
  succeed(engine.call(["exec", "-i", "-w", cwd, name, ...argv], input), argv.join(" "));
