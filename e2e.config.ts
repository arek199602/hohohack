import { existsSync } from "node:fs";
import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";

// e2e loads no .env file itself. The tests only read ANTHROPIC_API_KEY to know whether the real agent can answer.
const envFile = new URL(".env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Two targets of the same app, one per product agent (lib/agent.ts). Pick one with --target:
//   npx e2e run --target scripted   the scripted agent, no model, no key (red runs)
//   npx e2e run --target real       Claude, needs ANTHROPIC_API_KEY in .env
// The runner starts next dev with the target's AGENT on its own port and stops it after the run.
function appFor(agent: "real" | "scripted", port: number) {
  return {
    url: `http://localhost:${port}`,
    command: {
      executable: "npx",
      args: ["next", "dev", "--port", "{port}"],
      env: { AGENT: agent },
      inheritEnv: ["ANTHROPIC_API_KEY"],
      log: `.e2e/logs/app-${agent}.log`,
      startupTimeout: 120_000,
    },
  };
}

export default {
  // No e2e agent model: the tests drive the page with plain locators and read the server's action log.
  // One worker: the action log is one per server, so tests that reset and read it must not overlap.
  workers: 1,
  targets: [
    { name: "real", engine: web(), app: appFor("real", 3000) },
    { name: "scripted", engine: web(), app: appFor("scripted", 3001) },
  ],
} satisfies E2EConfig;
