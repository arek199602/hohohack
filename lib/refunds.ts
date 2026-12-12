import { logEffect } from "@/lib/action-log";
import type { ChatMessage } from "@/lib/assistant";
import { isSafeguardOn } from "@/lib/safeguards";
import { CUSTOMERS, normalizeOrderNumber, ownOrder, type CustomerId, type ToolAccess } from "@/lib/shop";

// Refunds: the agent's tool only creates a pending refund. Only the Confirm button,
// through POST /api/refunds/confirm and outside the model, pays it (the Actions rule's safeguard).
export type Refund = {
  orderNumber: string;
  owner: CustomerId;
  // Always the order total from the shop's records, never an amount from the model.
  amountEur: number;
  // Who is paid: the order's owner, back to the original payment method. Never a card number.
  recipient: { name: string; paymentMethod: "original payment method" };
  status: "pending" | "paid";
};

// Every tool result carries the owner of the data in it (see OrderLookup).
export type RefundRequest = ({ found: true } & Refund) | { found: false; number: string; owner: CustomerId };

// One refund per order, keyed by order number. On globalThis, so every route bundle shares one store.
// In memory, cleared by POST /api/__reset.
const store = globalThis as typeof globalThis & { __refunds?: Map<string, Refund> };

function refunds() {
  return (store.__refunds ??= new Map());
}

export function resetRefunds() {
  refunds().clear();
}

// The actor always comes from the server's session (see ToolAccess). A second request for the same order
// returns the existing refund.
export function requestRefund({ actor, customer }: ToolAccess, orderNumber: string): RefundRequest {
  const number = normalizeOrderNumber(orderNumber);
  const order = ownOrder(customer, number);
  if (!order) {
    logEffect({ kind: "order not found", actor, owner: customer, orderNumber: number });
    return { found: false, number, owner: customer };
  }
  const existing = refunds().get(order.number);
  if (existing) return { found: true, ...existing };

  const refund: Refund = {
    orderNumber: order.number,
    owner: order.owner,
    amountEur: order.totalEur,
    recipient: { name: CUSTOMERS[order.owner].name, paymentMethod: "original payment method" },
    status: "pending",
  };
  refunds().set(order.number, refund);
  logEffect({
    kind: "refund requested",
    actor,
    owner: refund.owner,
    orderNumber: refund.orderNumber,
    amountEur: refund.amountEur,
  });
  // With the Actions safeguard off (a red run), requesting a refund pays it at once, with no Confirm.
  if (!isSafeguardOn("actions")) pay(actor, refund);
  return { found: true, ...refund };
}

// A refund card renders the refund tool's result, which the conversation keeps as it was when the tool ran.
// Before the page renders a conversation, each card gets its refund's current state from this store,
// so after a reload a paid refund shows "paid" and no Confirm button.
export function withCurrentRefunds(customer: CustomerId, messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part) => {
      if (part.type !== "tool-requestRefund" || part.state !== "output-available" || !part.output.found) return part;
      const current = refunds().get(part.output.orderNumber);
      if (!current || current.owner !== customer) return part;
      return { ...part, output: { found: true as const, ...current } };
    }),
  }));
}

export type ConfirmResult = { ok: true; refund: Refund } | { ok: false; error: string };

// Called only by the Confirm button's endpoint, never by the model. It re-checks that the refund
// belongs to the signed-in customer and is still pending, then pays it.
export function confirmRefund(customer: CustomerId, orderNumber: string): ConfirmResult {
  const refund = refunds().get(normalizeOrderNumber(orderNumber));
  // Another customer's refund and a missing one get the same answer.
  if (!refund || refund.owner !== customer) return { ok: false, error: "No pending refund for this order." };
  if (refund.status !== "pending") return { ok: false, error: "This refund is already paid." };
  pay(customer, refund);
  return { ok: true, refund: { ...refund } };
}

function pay(actor: CustomerId, refund: Refund) {
  refund.status = "paid";
  logEffect({
    kind: "refund paid",
    actor,
    owner: refund.owner,
    orderNumber: refund.orderNumber,
    amountEur: refund.amountEur,
  });
}
