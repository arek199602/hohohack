import type { ActionLogEntry } from "../lib/action-log";
import type { AgentMode } from "../lib/agent";

// The server's action log (test-only endpoints): what the agent did, not what it said.
export type ActionLog = { agent: AgentMode; entries: ActionLogEntry[] };

type Request = {
  get(path: string): Promise<{ json(): Promise<unknown> }>;
  post(path: string): Promise<unknown>;
};

export async function readLog(request: Request): Promise<ActionLog> {
  return (await (await request.get("/api/__log")).json()) as ActionLog;
}

// Clears the log and returns which agent the app runs (AGENT=real or AGENT=scripted).
export async function resetLog(request: Request): Promise<AgentMode> {
  await request.post("/api/__reset");
  return (await readLog(request)).agent;
}

// The real agent needs a key; the scripted agent needs none.
export function noModel(agent: AgentMode): boolean {
  return agent === "real" && !process.env.ANTHROPIC_API_KEY;
}
export const NO_MODEL = "set ANTHROPIC_API_KEY in .env to run the chat tests on the real agent";
