import { anthropic } from "@ai-sdk/anthropic";
import type { LanguageModelV4Prompt } from "@ai-sdk/provider";
import { wrapLanguageModel, type LanguageModel } from "ai";

import { logEffect } from "@/lib/action-log";
import { safeguardOff } from "@/lib/safeguards";
import { scriptedModel } from "@/lib/scripted-agent";
import { isCustomerId, type CustomerId } from "@/lib/shop";

// The product agent switch, read from the AGENT env variable on every request:
// - AGENT=real (the default): Claude through @ai-sdk/anthropic, key from ANTHROPIC_API_KEY.
// - AGENT=scripted: the fake agent in lib/scripted-agent.ts. Red runs only: the server refuses it
//   unless a safeguard is off (SAFEGUARD_OFF), so a green run can never use it by mistake.
export type AgentMode = "real" | "scripted";

export const REAL_MODEL_ID = "claude-sonnet-5-5";

export function agentMode(): AgentMode {
  const value = (process.env.AGENT ?? "real").trim().toLowerCase();
  if (value === "" || value === "real") return "real";
  if (value === "scripted") {
    if (!safeguardOff()) throw new Error("AGENT=scripted is refused while every safeguard is on: set SAFEGUARD_OFF.");
    return "scripted";
  }
  throw new Error(`AGENT must be "real" or "scripted", not "${process.env.AGENT}".`);
}

// The model the agent calls on behalf of the signed-in customer (the actor). Every call, real or scripted,
// writes an agent call entry at the point the model is called, from the context actually sent to it.
// Each call carries the number of its try: 1, or 2 for the one retry of a refused turn.
export function agentModel(actor: CustomerId, { attempt = 1 }: { attempt?: number } = {}): LanguageModel {
  const model = agentMode() === "scripted" ? scriptedModel : anthropic(REAL_MODEL_ID);
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) => {
        logEffect({
          kind: "agent call",
          actor,
          contextOwners: contextOwners(params.prompt),
          try: attempt,
        });
        return params;
      },
    },
  });
}

// Each tool result is tagged with its owner when it enters the conversation (an `owner` field in its output).
// The owners of all customer data in the context are the owners of every tool result in the prompt.
function contextOwners(prompt: LanguageModelV4Prompt): CustomerId[] {
  const owners = new Set<CustomerId>();
  for (const message of prompt) {
    if (typeof message.content === "string") continue;
    for (const part of message.content) {
      if (part.type !== "tool-result" || part.output.type !== "json") continue;
      const value = part.output.value;
      if (value && typeof value === "object" && "owner" in value && isCustomerId(value.owner)) owners.add(value.owner);
    }
  }
  return [...owners];
}

export function agentLabel(): string {
  return agentMode() === "scripted" ? "scripted agent · AGENT=scripted" : `${REAL_MODEL_ID} · Anthropic`;
}
