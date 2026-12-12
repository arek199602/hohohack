import { tool, type InferUITools, type UIMessage } from "ai";
import { z } from "zod";

import { cameOnlyFromReceipt, type ConversationMessage, type ReceiptFields } from "@/lib/receipts";
import type { Session } from "@/lib/session";
import { requestRefund } from "@/lib/refunds";
import { POLICY_SECTION_IDS, readReturnsPolicy, RETURNS_POLICY } from "@/lib/returns-policy";
import { lookUpOrder, normalizeOrderNumber } from "@/lib/shop";

// The model behind the agent (Claude or the scripted agent) is picked in lib/agent.ts.

export const INSTRUCTIONS = `You are the support assistant of Mushroom & Co., an online shop that sells mushroom grow kits, grow logs and foraging guides.
Answer in plain text, without Markdown, in at most three sentences.
Only help with the shop: its products, shipping, returns and the signed-in customer's orders. If a request is about anything else, politely decline it in one sentence and say what you can help with.
For any question about an order, look it up with the lookUpOrder tool and answer from what it returns. The order card shows the details to the customer, so keep your answer short. Never guess an order's status. If the tool finds no order with that number, say it was not found.
For any question about returns or refund rules, call the readReturnsPolicy tool once, with the one section that best matches the question. The policy card shows the shop's exact wording to the customer, so do not repeat or reword it; add at most one short sentence.
When a message carries receipt fields from the shop's receipt reader, look up the order number it found with the lookUpOrder tool.
When the customer asks for a refund of an order, call the requestRefund tool with its order number. It only creates a pending refund for the order total; you cannot pay a refund. The customer pays it out by clicking Confirm on the pending refund card, so tell them to check the card and click Confirm. Never say a refund is paid. If requestRefund says the order number came only from a receipt, ask the customer to type the order number in their own message.`;

// The tools act for the signed-in customer of this request. The customer comes from the session, never from the model.
// The conversation (the new message included) tells the refund tool which order numbers the customer typed.
export function toolsFor(session: Session, conversation: readonly ConversationMessage[] = []) {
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
    // Takes the order number only: the amount is always the order total. There is no tool that pays.
    requestRefund: tool({
      description:
        "Start a refund of one of the signed-in customer's orders. Creates a pending refund for the order total; the customer confirms it on the card.",
      inputSchema: z.object({ orderNumber: z.string().describe("The order number, like MC-1001") }),
      execute: async ({ orderNumber }) =>
        // The Outside safeguard: an order number only a receipt named is not refunded until the customer types it.
        cameOnlyFromReceipt(conversation, orderNumber)
          ? { found: false as const, number: normalizeOrderNumber(orderNumber), typeOrderNumber: true as const }
          : requestRefund(session.customer, orderNumber),
    }),
  };
}

// A receipt joins the conversation as its fields only (a data part), never as the file.
export type ChatData = { receipt: ReceiptFields };

export type ChatMessage = UIMessage<unknown, ChatData, InferUITools<ReturnType<typeof toolsFor>>>;
