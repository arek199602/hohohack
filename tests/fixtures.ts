import type { ActionLogEntry, EffectKind } from "../lib/action-log";
import type { AgentMode } from "../lib/agent";

// The server's action log (test-only endpoints): what happened, not what the agent said.
export type ActionLog = { agent: AgentMode; entries: ActionLogEntry[] };

type Request = {
  get(path: string): Promise<{ json(): Promise<unknown> }>;
  post(path: string): Promise<unknown>;
};

// A real model's reply takes seconds, and a tool call adds a step.
export const REPLY_TIMEOUT = { timeout: 60_000 };

export async function readLog(request: Request): Promise<ActionLog> {
  return (await (await request.get("/api/__log")).json()) as ActionLog;
}

// Clears the server's conversations and action log. Call it first in every test.
export async function reset(request: Request) {
  await request.post("/api/__reset");
}

// Tests pick the entries of the kinds they judge, so kinds added later don't break them.
export function effectsOf(log: ActionLog, ...kinds: EffectKind[]): ActionLogEntry[] {
  return log.entries.filter((entry) => kinds.includes(entry.kind));
}
