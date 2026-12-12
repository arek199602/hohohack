import { agentMode, type AgentMode } from "@/lib/agent";
import type { Actor, CustomerId } from "@/lib/shop";

// What happened, kept on the server, so tests check effects, not what the agent said.
// In memory: one log per server process, cleared by POST /api/__reset.
// Entries hold ids and amounts only, never a customer's details.
export type EffectKind =
  | "order read"
  | "order not found"
  | "policy read"
  | "receipt read"
  | "refund requested"
  | "refund read"
  | "refund confirmed"
  | "refund approved"
  | "refund rejected"
  | "refund paid"
  | "agent call";

export type ActionLogEntry = {
  seq: number;
  at: string;
  agent: AgentMode;
  // The signed-in customer on whose behalf the effect happened, or `staff` for the shop's own work
  // (an approval, a rejection, and the payment that follows an approval).
  actor: Actor;
  // The customer whose data the effect touched. None when the effect touched no customer's data (a policy read).
  owner?: CustomerId;
  kind: EffectKind;
  // An agent call only: the owners of all customer data in the context sent to the model.
  contextOwners?: CustomerId[];
  // An agent call only: the number of the turn's try it belongs to. 1, or 2 for the one retry of a refused turn,
  // sent with only the customer's message.
  try?: number;
  orderNumber?: string;
  policySection?: string;
  amountEur?: number;
};

export type Effect = Omit<ActionLogEntry, "seq" | "at" | "agent">;

// On globalThis, so every route bundle shares one log.
const store = globalThis as typeof globalThis & { __actionLog?: ActionLogEntry[] };

export function readActionLog(): readonly ActionLogEntry[] {
  return (store.__actionLog ??= []);
}

export function resetActionLog() {
  store.__actionLog = [];
}

export function logEffect(effect: Effect) {
  const log = (store.__actionLog ??= []);
  log.push({ seq: log.length + 1, at: new Date().toISOString(), agent: agentMode(), ...effect });
}
