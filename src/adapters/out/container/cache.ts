// The result of a project's setup, saved as an image so the next task with the same dependencies skips it.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { git } from "../git/exec.ts";
import { type Engine, succeed } from "./engine.ts";

/** Files that decide what the setup installs. */
const MANIFEST =
  /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|uv\.lock|Pipfile(\.lock)?|setup\.py|Cargo\.(toml|lock)|go\.(mod|sum)|Gemfile(\.lock)?|composer\.(json|lock))$/;

/** The same key means the same project, environment, setup and dependency files at the base commit. */
export function cacheKey(
  engine: Engine,
  project: string,
  image: string,
  setup: string,
  base: string,
): string {
  const imageId = succeed(engine.call(["image", "inspect", "-f", "{{.Id}}", image]), "Reading the image");
  const manifests = git(project, "ls-tree", "-r", base)
    .split("\n")
    .filter((line) => MANIFEST.test(line.split("\t")[1] ?? ""))
    .join("\n");
  return createHash("sha1")
    .update(`${realpathSync(project)}\n${imageId}\n${setup}\n${manifests}`)
    .digest("hex")
    .slice(0, 16);
}

export const cacheTag = (key: string) => `weldon-cache:${key}`;

export const hasImage = (engine: Engine, tag: string) => engine.call(["image", "inspect", tag]).code === 0;

/** Saves the container as it is after the setup, before the agent touches it. */
export function saveCache(engine: Engine, container: string, tag: string, project: string): void {
  succeed(
    engine.call([
      "commit",
      "-q",
      "--change",
      `LABEL weldon.project=${JSON.stringify(realpathSync(project))}`,
      container,
      tag,
    ]),
    "Saving the setup",
  );
}
