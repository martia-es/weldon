// The image every task container starts from.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Engine, succeed } from "./engine.ts";

/** Where a project describes its own environment. Read from the project, never from a task's copy. */
export const PROJECT_RECIPE = "Dockerfile.weldon";

export const DEFAULT_RECIPE = `FROM docker.io/library/node:24-alpine
RUN apk add --no-cache git bash
RUN mkdir /work && chown node:node /work
USER node
WORKDIR /work
`;

/**
 * Builds the image, or finds it already built: the engine's own cache makes a repeated build almost instant, and
 * changes in the recipe or in what it copies are noticed by it.
 */
export function buildImage(engine: Engine, project: string): string {
  const tag = `weldon-env:${createHash("sha1").update(realpathSync(project)).digest("hex").slice(0, 8)}`;
  const own = join(project, PROJECT_RECIPE);
  if (existsSync(own)) {
    succeed(engine.call(["build", "-q", "-t", tag, "-f", own, project]), "Building the environment image");
    return tag;
  }
  const dir = mkdtempSync(join(tmpdir(), "weldon-image-"));
  try {
    writeFileSync(join(dir, "Dockerfile"), DEFAULT_RECIPE);
    succeed(engine.call(["build", "-q", "-t", tag, dir]), "Building the environment image");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return tag;
}
