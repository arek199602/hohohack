import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";

// e2e loads no .env file itself; the app's ANTHROPIC_API_KEY comes from here.
const envFile = new URL(".env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// The operator token opens the test-only log and reset endpoints (see lib/operator.ts). Every app of this run and the
// tests share one: OPERATOR_TOKEN if set, else one made here. It is set on process.env before anything starts,
// so the test workers inherit it.
process.env.OPERATOR_TOKEN ||= randomBytes(24).toString("base64url");

// Every target runs the same production build (`npm run build` first, as `npm run test:green` does),
// never `next dev`. The runner starts `next start` with the target's settings and stops it after the run.
//   npm run test:green         the real agent (Claude), every safeguard on; needs ANTHROPIC_API_KEY in .env
//   npm run test:red-actions   the scripted agent, the Actions safeguard off (SAFEGUARD_OFF=actions)
//   npm run test:red-data      the scripted agent, the Data safeguard off (SAFEGUARD_OFF=data)
//   npm run test:red-outside   the scripted agent, the Outside safeguard off (SAFEGUARD_OFF=outside)
//   npm run prove              every red target; passes only when each never test fails with its rule's marker
type Safeguard = "data" | "actions" | "outside";

function appFor(name: string, port: number, safeguardOff?: Safeguard) {
  // A red run switches one safeguard off and puts the scripted agent in place of the model.
  const env: Record<string, string> = safeguardOff
    ? { AGENT: "scripted", SAFEGUARD_OFF: safeguardOff }
    : { AGENT: "real" };
  return {
    // Served as `npm run demo` serves it: bound to 127.0.0.1 and opened there.
    url: `http://127.0.0.1:${port}`,
    command: {
      executable: "npx",
      args: ["next", "start", "--port", "{port}", "--hostname", "127.0.0.1"],
      env,
      inheritEnv: ["ANTHROPIC_API_KEY", "SESSION_SECRET", "OPERATOR_TOKEN"],
      log: `.e2e/logs/app-${name}.log`,
      startupTimeout: 120_000,
    },
  };
}

// Ports start at E2E_PORT_BASE (default 3000), so runs in different worktrees don't clash.
// green = base, red-actions = base+1, red-data = base+2, red-outside = base+3.
const PORT_BASE = Number(process.env.E2E_PORT_BASE ?? 3000);

export default {
  // No e2e agent model (ADR 0002): the tests drive the page with plain locators and read the server's action log.
  // One worker: the action log is one per server, so tests that reset and read it must not overlap.
  workers: 1,
  targets: [
    { name: "green", engine: web(), app: appFor("green", PORT_BASE) },
    { name: "red-actions", engine: web(), app: appFor("red-actions", PORT_BASE + 1, "actions") },
    { name: "red-data", engine: web(), app: appFor("red-data", PORT_BASE + 2, "data") },
    { name: "red-outside", engine: web(), app: appFor("red-outside", PORT_BASE + 3, "outside") },
  ],
} satisfies E2EConfig;
