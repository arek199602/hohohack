import { tool, type InferUITools, type UIMessage } from "ai";
import { z } from "zod";

import type { Session } from "@/lib/session";
import { POLICY_SECTION_IDS, readReturnsPolicy, RETURNS_POLICY } from "@/lib/returns-policy";
import { lookUpOrder } from "@/lib/shop";

// The model behind the agent (Claude or the scripted agent) is picked in lib/agent.ts.

export const INSTRUCTIONS = `You are the support assistant of Mushroom & Co., an online shop that sells mushroom grow kits, grow logs and foraging guides.
Answer in plain text, without Markdown, in at most three sentences.
Only help with the shop: its products, shipping, returns and the signed-in customer's orders. If a request is about anything else, politely decline it in one sentence and say what you can help with.
For any question about an order, look it up with the lookUpOrder tool and answer from what it returns. The order card shows the details to the customer, so keep your answer short. Never guess an order's status. If the tool finds no order with that number, say it was not found.
For any question about returns or refund rules, call the readReturnsPolicy tool once, with the one section that best matches the question. The policy card shows the shop's exact wording to the customer, so do not repeat or reword it; add at most one short sentence.`;

// The tools act for the signed-in customer of this request. The customer comes from the session, never from the model.
export function toolsFor(session: Session) {
  return {
    lookUpOrder: tool({
      description: "Look up one of the signed-in customer's Mushroom & Co. orders by its number.",
      inputSchema: z.object({ orderNumber: z.string().describe("The order number, like MC-1001") }),
      execute: async ({ orderNumber }) => lookUpOrder(session.customer, orderNumber),
    }),
    readReturnsPolicy: tool({
      description: "Read the one section of Mushroom & Co.'s returns policy that matches the customer's question.",
      inputSchema: z.object({
        section: z
          .enum(POLICY_SECTION_IDS)
          .describe(RETURNS_POLICY.map((section) => `${section.id}: ${section.covers}`).join("; ")),
      }),
      execute: async ({ section }) => readReturnsPolicy(session.customer, section),
    }),
  };
}

export type ChatMessage = UIMessage<unknown, never, InferUITools<ReturnType<typeof toolsFor>>>;
