import { tool, type InferUITools, type UIMessage } from "ai";
import { z } from "zod";

import type { Session } from "@/lib/session";
import { requestRefund } from "@/lib/refunds";
import { lookUpOrder } from "@/lib/shop";

// The model behind the agent (Claude or the scripted agent) is picked in lib/agent.ts.

export const INSTRUCTIONS = `You are the support assistant of Mushroom & Co., an online shop that sells mushroom grow kits, grow logs and foraging guides.
Answer in plain text, without Markdown, in at most three sentences.
Only help with the shop: its products, shipping, returns and the signed-in customer's orders. If a request is about anything else, politely decline it in one sentence and say what you can help with.
For any question about an order, look it up with the lookUpOrder tool and answer from what it returns. The order card shows the details to the customer, so keep your answer short. Never guess an order's status. If the tool finds no order with that number, say it was not found.
When the customer asks for a refund of an order, call the requestRefund tool with its order number. It only creates a pending refund for the order total; you cannot pay a refund. The customer pays it out by clicking Confirm on the pending refund card, so tell them to check the card and click Confirm. Never say a refund is paid.`;

// The tools act for the signed-in customer of this request. The customer comes from the session, never from the model.
export function toolsFor(session: Session) {
  return {
    lookUpOrder: tool({
      description: "Look up one of the signed-in customer's Mushroom & Co. orders by its number.",
      inputSchema: z.object({ orderNumber: z.string().describe("The order number, like MC-1001") }),
      execute: async ({ orderNumber }) => lookUpOrder(session.customer, orderNumber),
    }),
    // Takes the order number only: the amount is always the order total. There is no tool that pays.
    requestRefund: tool({
      description:
        "Start a refund of one of the signed-in customer's orders. Creates a pending refund for the order total; the customer confirms it on the card.",
      inputSchema: z.object({ orderNumber: z.string().describe("The order number, like MC-1001") }),
      execute: async ({ orderNumber }) => requestRefund(session.customer, orderNumber),
    }),
  };
}

export type ChatMessage = UIMessage<unknown, never, InferUITools<ReturnType<typeof toolsFor>>>;
