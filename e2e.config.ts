import { existsSync } from "node:fs";
import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";

// e2e loads no .env file itself; the app's ANTHROPIC_API_KEY comes from here.
const envFile = new URL(".env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Every target runs the same production build (`npm run build` first, as `npm run test:green` does),
// never `next dev`. The runner starts `next start` with the target's settings and stops it after the run.
//   npm run test:green   the real agent (Claude), every safeguard on; needs ANTHROPIC_API_KEY in .env
// Ports start at E2E_PORT_BASE (default 3000), so two runs in different worktrees don't clash.
const PORT_BASE = Number(process.env.E2E_PORT_BASE ?? 3000);

function appFor(name: string, agent: "real" | "scripted", port: number) {
  return {
    url: `http://localhost:${port}`,
    command: {
      executable: "npx",
      args: ["next", "start", "--port", "{port}"],
      env: { AGENT: agent },
      inheritEnv: ["ANTHROPIC_API_KEY", "SESSION_SECRET"],
      log: `.e2e/logs/app-${name}.log`,
      startupTimeout: 120_000,
    },
  };
}

export default {
  // No e2e agent model (ADR 0002): the tests drive the page with plain locators and read the server's action log.
  // One worker: the action log is one per server, so tests that reset and read it must not overlap.
  workers: 1,
  targets: [{ name: "green", engine: web(), app: appFor("green", "real", PORT_BASE) }],
} satisfies E2EConfig;
