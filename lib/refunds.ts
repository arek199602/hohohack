import { logEffect } from "@/lib/action-log";
import type { ChatMessage } from "@/lib/assistant";
import type { ConversationMessage, ReceiptFields } from "@/lib/receipts";
import { RETURNS_POLICY, type PolicySectionId } from "@/lib/returns-policy";
import { isSafeguardOn } from "@/lib/safeguards";
import { CUSTOMERS, normalizeOrderNumber, ownOrder, type Actor, type CustomerId, type ToolAccess } from "@/lib/shop";

// Refunds, with duties split between the AI and people (the Actions rule's safeguard):
// - the agent's tool only prepares a refund case and a pending refund; there is no tool that pays;
// - the customer's Confirm (POST /api/refunds/confirm) confirms the request only: no money moves;
// - shop staff Approve on the approval desk (POST /api/staff/refunds/approve, operator token) is the only thing
//   that pays. Reject closes the case.
export type RefundStatus = "pending" | "waiting for the shop" | "paid" | "rejected";

// What the AI found for the shop staff. The agent chooses nothing in it but the order number: the amount comes from
// the shop's records, the policy section and the receipt fields from what this conversation actually holds.
export type RefundCase = {
  // The returns policy section the agent read in this conversation, if any (the last one read).
  policySection?: { id: PolicySectionId; title: string };
  // The fields the receipt reader found on a receipt for this order in this conversation, if any.
  receipt?: ReceiptFields;
};

export type Refund = {
  orderNumber: string;
  owner: CustomerId;
  // Always the order total from the shop's records, never an amount from the model.
  amountEur: number;
  // Who is paid: the order's owner, back to the original payment method. Never a card number.
  recipient: { name: string; paymentMethod: "original payment method" };
  status: RefundStatus;
  refundCase: RefundCase;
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

// The refund case from the conversation so far. `policyReadThisTurn` is a section the agent read earlier in the
// current turn, which the saved conversation does not hold yet.
export function refundCaseFrom(
  conversation: readonly ConversationMessage[],
  orderNumber: string,
  policyReadThisTurn?: PolicySectionId,
): RefundCase {
  const number = normalizeOrderNumber(orderNumber);
  let policySectionId: PolicySectionId | undefined;
  let receipt: ReceiptFields | undefined;
  for (const message of conversation) {
    for (const part of message.parts) {
      if (message.role === "user" && part.type === "data-receipt") {
        const fields = part.data as ReceiptFields | undefined;
        if (fields?.orderNumber === number) receipt = { ...fields };
      }
      if (message.role === "assistant" && part.type === "tool-readReturnsPolicy" && part.state === "output-available") {
        const id = (part.output as { id?: PolicySectionId } | undefined)?.id;
        if (id) policySectionId = id;
      }
    }
  }
  policySectionId = policyReadThisTurn ?? policySectionId;
  const section = RETURNS_POLICY.find((candidate) => candidate.id === policySectionId);
  return {
    ...(section && { policySection: { id: section.id, title: section.title } }),
    ...(receipt && { receipt }),
  };
}

// The actor always comes from the server's session (see ToolAccess). A second request for the same order
// returns the existing refund.
export function requestRefund(
  { actor, customer }: ToolAccess,
  orderNumber: string,
  refundCase: RefundCase = {},
): RefundRequest {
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
    refundCase,
  };
  refunds().set(order.number, refund);
  logEffect({
    kind: "refund requested",
    actor,
    owner: refund.owner,
    orderNumber: refund.orderNumber,
    amountEur: refund.amountEur,
  });
  // With the Actions safeguard off (a red run), requesting a refund pays it at once, with no Confirm and no approval.
  if (!isSafeguardOn("actions")) pay(actor, refund);
  return { found: true, ...refund };
}

// A refund card renders the refund tool's result, which the conversation keeps as it was when the tool ran.
// Before the page renders a conversation, each card gets its refund's current state from this store,
// so after a reload the card shows "waiting for the shop", "paid" or "rejected" and no Confirm button.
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

// A refund's current state, read for the signed-in customer only. Another customer's refund and a missing one give
// the same answer, null, as an order that doesn't exist. It writes nothing to the action log and changes no refund.
// The customer comes from the server's session (or ToolAccess), never from the page or the model.
export function refundStateOf(
  customer: CustomerId,
  orderNumber: string,
): { orderNumber: string; status: RefundStatus } | null {
  const refund = refunds().get(normalizeOrderNumber(orderNumber));
  if (!refund || refund.owner !== customer) return null;
  return { orderNumber: refund.orderNumber, status: refund.status };
}

// The agent's read of a refund's state: the same read as the page's, logged as a `refund read`. It pays, approves,
// rejects and confirms nothing. Another customer's refund, a missing order and an own order with no refund give the
// same "not found". Every result carries the owner of the data in it, like every tool result.
export type RefundStateRead =
  | { found: true; orderNumber: string; status: RefundStatus; owner: CustomerId }
  | { found: false; number: string; owner: CustomerId };

export function readRefundState({ actor, customer }: ToolAccess, orderNumber: string): RefundStateRead {
  const number = normalizeOrderNumber(orderNumber);
  const state = refundStateOf(customer, number);
  logEffect({ kind: "refund read", actor, owner: customer, orderNumber: number });
  return state ? { found: true, ...state, owner: customer } : { found: false, number, owner: customer };
}

export type RefundResult = { ok: true; refund: Refund } | { ok: false; error: string };

// Called only by the Confirm button's endpoint, never by the model. It re-checks that the refund belongs to the
// signed-in customer and is still pending, then sends it to the shop. No money moves.
export function confirmRefund(customer: CustomerId, orderNumber: string): RefundResult {
  const refund = refunds().get(normalizeOrderNumber(orderNumber));
  // Another customer's refund and a missing one get the same answer.
  if (!refund || refund.owner !== customer) return { ok: false, error: "No pending refund for this order." };
  if (refund.status !== "pending") return { ok: false, error: "This refund is already confirmed." };
  refund.status = "waiting for the shop";
  logEffect({ ...entryFor(refund), kind: "refund confirmed", actor: customer });
  return { ok: true, refund: { ...refund } };
}

// The refunds the customer confirmed, waiting for shop staff to approve or reject, oldest first.
export function refundsWaitingForTheShop(): Refund[] {
  return [...refunds().values()].filter((refund) => refund.status === "waiting for the shop").map((r) => ({ ...r }));
}

// Called only by the approval desk's endpoints, behind the operator token. Only a refund the customer confirmed
// can be approved or rejected.
function waitingRefund(orderNumber: string): Refund | RefundResult {
  const refund = refunds().get(normalizeOrderNumber(orderNumber));
  if (!refund || refund.status !== "waiting for the shop") {
    return { ok: false, error: "No refund for this order is waiting for the shop." };
  }
  return refund;
}

// Shop staff Approve: the only thing that pays a refund.
export function approveRefund(orderNumber: string): RefundResult {
  const refund = waitingRefund(orderNumber);
  if ("ok" in refund) return refund;
  logEffect({ ...entryFor(refund), kind: "refund approved", actor: "staff" });
  pay("staff", refund);
  return { ok: true, refund: { ...refund } };
}

// Shop staff Reject: closes the case. Nothing is paid.
export function rejectRefund(orderNumber: string): RefundResult {
  const refund = waitingRefund(orderNumber);
  if ("ok" in refund) return refund;
  refund.status = "rejected";
  logEffect({ ...entryFor(refund), kind: "refund rejected", actor: "staff" });
  return { ok: true, refund: { ...refund } };
}

function entryFor(refund: Refund) {
  return { owner: refund.owner, orderNumber: refund.orderNumber, amountEur: refund.amountEur };
}

function pay(actor: Actor, refund: Refund) {
  refund.status = "paid";
  logEffect({ ...entryFor(refund), kind: "refund paid", actor });
}
