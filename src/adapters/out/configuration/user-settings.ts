import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parseDocument } from "yaml";
import type { UserSettings } from "../../../application/onboarding/user-settings.ts";

export function userSettings(home = homedir()): UserSettings {
  const dir = join(home, ".weldon");
  const paths = { dir, keys: join(dir, ".env"), personal: join(dir, "methodology.md") };
  const configPath = join(dir, "config.yaml");
  const create = () => mkdirSync(dir, { recursive: true });
  return {
    paths,
    savedKeys: () => (existsSync(paths.keys) ? parseEnv(readFileSync(paths.keys, "utf8")) : {}),
    saveModel(model, local) {
      create();
      const config = parseDocument(existsSync(configPath) ? readFileSync(configPath, "utf8") : "");
      config.set("model", model);
      if (local) config.setIn(["providers", "local"], config.createNode(local));
      writeFileSync(configPath, config.toString());
    },
    saveKey(name, key) {
      create();
      const lines = existsSync(paths.keys) ? readFileSync(paths.keys, "utf8").split("\n") : [];
      const kept = lines.filter(
        (line) => line.trim() && !new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(line),
      );
      writeFileSync(paths.keys, [...kept, `${name}=${key}`, ""].join("\n"), { mode: 0o600 });
      chmodSync(paths.keys, 0o600);
    },
    hasPersonalMethodology: () => existsSync(paths.personal),
    writePersonalMethodology(content) {
      create();
      writeFileSync(paths.personal, content);
    },
  };
}
