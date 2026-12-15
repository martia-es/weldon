import { tmpdir } from "node:os";
import type { CommandExecutor } from "../../../ports/process-executor.ts";
import { run } from "../sandbox/sandboxed-runner.ts";
import { setNetwork } from "./container.ts";
import type { Engine } from "./engine.ts";

/** Commands inside the task's container. Its network follows what the request allows. */
export function containerRunner(engine: Engine, name: string): CommandExecutor {
  let networkOn: boolean | undefined;
  return {
    async run({ argv, cwd, signal, timeoutMs, allowNetwork = false }) {
      if (networkOn !== allowNetwork) {
        setNetwork(engine, name, allowNetwork);
        networkOn = allowNetwork;
      }
      const result = await run([engine.cmd, "exec", "-w", cwd, name, ...argv], tmpdir(), signal, timeoutMs);
      // Killing the client leaves the command running inside.
      if (result.code === 1 && /(Timed out|Cancelled by the user)$/.test(result.output))
        engine.call(["exec", name, "sh", "-c", "kill -KILL -1"]);
      return result;
    },
  };
}
