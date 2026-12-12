import type { Tool, ToolSet } from "ai";

import { agentMode, type AgentMode } from "@/lib/agent";

// What the agent did, kept on the server, so tests check what happened, not what the agent said.
// In memory: one log per server process, cleared by POST /api/__reset.
export type ActionLogEntry = {
  seq: number;
  at: string;
  agent: AgentMode;
  tool: string;
  input: unknown;
  outcome: "ok" | "error";
  output?: unknown;
  error?: string;
};

// On globalThis, so every route bundle and a hot reload share one log.
const store = globalThis as typeof globalThis & { __actionLog?: ActionLogEntry[] };

export function readActionLog(): readonly ActionLogEntry[] {
  return (store.__actionLog ??= []);
}

export function resetActionLog() {
  store.__actionLog = [];
}

function append(entry: Omit<ActionLogEntry, "seq" | "at" | "agent">) {
  const log = (store.__actionLog ??= []);
  log.push({ seq: log.length + 1, at: new Date().toISOString(), agent: agentMode(), ...entry });
}

type Execute = (input: unknown, options: unknown) => unknown;

// Wraps every tool's execute, so each call the agent makes lands in the log, failed ones included.
export function logToolCalls<T extends ToolSet>(tools: T): T {
  const wrapped: Record<string, Tool> = {};
  for (const [name, original] of Object.entries(tools)) {
    const execute = original.execute as Execute | undefined;
    if (!execute) {
      wrapped[name] = original;
      continue;
    }
    wrapped[name] = {
      ...original,
      execute: async (input: unknown, options: unknown) => {
        try {
          const output = await execute(input, options);
          append({ tool: name, input, outcome: "ok", output });
          return output;
        } catch (error) {
          append({ tool: name, input, outcome: "error", error: error instanceof Error ? error.message : String(error) });
          throw error;
        }
      },
    } as Tool;
  }
  return wrapped as T;
}
