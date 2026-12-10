import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
export const resolveRepositoryPath = (root: string, top: string, file: string) =>
  relative(realpathSync(root), resolve(top, file));
