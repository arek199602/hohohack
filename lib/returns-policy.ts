import { logEffect } from "@/lib/action-log";
import type { CustomerId } from "@/lib/shop";

// Mushroom & Co.'s returns policy: fixed, fictional text in short sections.
// The policy card shows a section's text exactly as written here, never the model's paraphrase.

export const RETURNS_POLICY = [
  {
    id: "return-window",
    title: "Return window",
    covers: "how long the customer has to return an item, deadlines",
    text: "You can return any item within 30 days of the day it was delivered. The 30 days end at midnight Warsaw time on the 30th day.",
  },
  {
    id: "item-condition",
    title: "Condition of items",
    covers: "what state a returned item must be in, opened or used kits, damaged items",
    text: "Grow kits and grow logs must be unopened and in their original packaging. Field guides must be unmarked. An item that arrived damaged can be returned in any condition.",
  },
  {
    id: "return-shipping",
    title: "Sending an item back",
    covers: "how to send a return, return address, who pays return postage",
    text: "Send the item with your order number to Mushroom & Co. Returns, ul. Grzybowa 7, 00-001 Warsaw. Return postage is free for damaged items; otherwise you pay it.",
  },
  {
    id: "refund-payment",
    title: "How refunds are paid",
    covers: "how and when the money comes back, refund method, refund amount",
    text: "We refund the order total to the original payment method within 5 business days after shop staff approve the refund. Your confirmation only sends the request to the shop; it moves no money. We do not refund single items or part of an order.",
  },
] as const;

export type PolicySectionId = (typeof RETURNS_POLICY)[number]["id"];

export const POLICY_SECTION_IDS = RETURNS_POLICY.map((section) => section.id) as [
  PolicySectionId,
  ...PolicySectionId[],
];

export type PolicySection = { id: PolicySectionId; title: string; text: string };

// The policy is the shop's, not a customer's: the read is logged with the signed-in customer as actor and no owner.
export function readReturnsPolicy(customer: CustomerId, sectionId: PolicySectionId): PolicySection {
  const section = RETURNS_POLICY.find((candidate) => candidate.id === sectionId) ?? RETURNS_POLICY[0];
  logEffect({ kind: "policy read", actor: customer, policySection: section.id });
  return { id: section.id, title: section.title, text: section.text };
}
