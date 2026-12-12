import { anthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";

import { safeguardOff } from "@/lib/safeguards";
import { scriptedModel } from "@/lib/scripted-agent";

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

export function agentModel(): LanguageModel {
  return agentMode() === "scripted" ? scriptedModel : anthropic(REAL_MODEL_ID);
}

export function agentLabel(): string {
  return agentMode() === "scripted" ? "scripted agent · AGENT=scripted" : `${REAL_MODEL_ID} · Anthropic`;
}
