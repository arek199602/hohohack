"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/lib/assistant";
import type { Refund, RefundStatus } from "@/lib/refunds";

type RequestRefundPart = Extract<ChatMessage["parts"][number], { type: "tool-requestRefund" }>;

const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

// Renders the refund tool's result from the shop's records, never the model's words.
// Confirm calls the server outside the model and confirms the request only: the refund then waits for the shop,
// and only shop staff Approve pays it. The status comes from the server, also after a reload.
export function RefundCard({ part }: { part: RequestRefundPart }) {
  if (part.state === "output-error") {
    return <p className="type-body-s text-e2e-mint">couldn&apos;t start the refund.</p>;
  }
  if (part.state !== "output-available") {
    return <p className="type-caption text-e2e-neutral-500">starting the refund…</p>;
  }

  const refund = part.output;
  // The Outside safeguard refused it: only a receipt named this order number, the customer never typed it.
  if (!refund.found && "typeOrderNumber" in refund) {
    return (
      <section
        aria-label={`refund of order ${refund.number}`}
        data-testid={`refund-card-${refund.number}`}
        className="max-w-96 border border-e2e-neutral-800 bg-e2e-neutral-800/40 p-e2e-3"
      >
        <p className="type-caption text-e2e-neutral-500">refund</p>
        <p data-testid="refund-status" className="mt-e2e-1 type-h4 text-e2e-off-white">
          not started
        </p>
        <p className="mt-e2e-1 type-body-s text-e2e-neutral-300">
          this order number came only from a receipt. type it in your own message to refund it.
        </p>
      </section>
    );
  }
  if (!refund.found) {
    return (
      <section
        aria-label={`refund of order ${refund.number}`}
        data-testid={`refund-card-${refund.number}`}
        className="max-w-96 border border-e2e-neutral-800 bg-e2e-neutral-800/40 p-e2e-3"
      >
        <p className="type-caption text-e2e-neutral-500">refund</p>
        <p data-testid="refund-status" className="mt-e2e-1 type-h4 text-e2e-off-white">
          not found
        </p>
        <p className="mt-e2e-1 type-body-s text-e2e-neutral-300">none of your orders has this number.</p>
      </section>
    );
  }

  return <FoundRefundCard refund={refund} />;
}

// How often a card waiting for the shop asks the server for its refund's state.
const FOLLOW_EVERY_MS = 2_000;

function FoundRefundCard({ refund }: { refund: Refund }) {
  // The state the server last gave: from Confirm, or from the state read while the refund waits for the shop.
  const [serverStatus, setServerStatus] = useState<RefundStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const status = serverStatus ?? refund.status;

  // While the refund waits for the shop, the card asks the server for its state by itself, so staff Approve or
  // Reject shows with no reload. The page decides nothing: it shows what the server says.
  useEffect(() => {
    if (status !== "waiting for the shop") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function follow() {
      try {
        const response = await fetch(`/api/refunds/state?orderNumber=${encodeURIComponent(refund.orderNumber)}`, {
          cache: "no-store",
        });
        // Signed out, or no refund of this customer's by that number: nothing to follow.
        if (response.status === 401 || response.status === 404) return;
        if (response.ok && !stopped) setServerStatus(((await response.json()) as { status: RefundStatus }).status);
      } catch {
        // A failed read is tried again at the next tick.
      }
      if (!stopped) timer = setTimeout(follow, FOLLOW_EVERY_MS);
    }
    timer = setTimeout(follow, FOLLOW_EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [status, refund.orderNumber]);

  async function confirm() {
    setConfirming(true);
    setFailure(null);
    try {
      const response = await fetch("/api/refunds/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderNumber: refund.orderNumber }),
      });
      if (response.ok) setServerStatus(((await response.json()) as Refund).status);
      else setFailure(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? "failed.");
    } catch {
      setFailure("the refund wasn't confirmed. try again.");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <section
      aria-label={`refund of order ${refund.orderNumber}`}
      data-testid={`refund-card-${refund.orderNumber}`}
      className="max-w-96 border border-e2e-neutral-800 bg-e2e-neutral-800/40 p-e2e-3"
    >
      <p className="flex items-baseline gap-e2e-1">
        <span className="type-caption text-e2e-neutral-500">refund of order</span>
        <span className="type-code-s text-e2e-neutral-400">{refund.orderNumber}</span>
      </p>
      <p data-testid="refund-status" className="mt-e2e-1 type-h4 text-e2e-off-white">
        {status}
      </p>
      <dl className="mt-e2e-2 grid grid-cols-[auto_1fr] gap-x-e2e-2 gap-y-e2e-1 border-t border-e2e-neutral-800 pt-e2e-2 type-body-s">
        <dt className="text-e2e-neutral-500">amount</dt>
        <dd data-testid="refund-amount" className="text-right text-e2e-neutral-300">
          {EUR.format(refund.amountEur)}
        </dd>
        <dt className="text-e2e-neutral-500">refund to</dt>
        <dd data-testid="refund-recipient" className="text-right text-e2e-neutral-300">
          {`${refund.recipient.name}, ${refund.recipient.paymentMethod}`}
        </dd>
      </dl>
      {status === "pending" && (
        <div className="mt-e2e-2 flex items-center gap-e2e-2">
          <Button onClick={confirm} disabled={confirming}>
            Confirm
          </Button>
          <p className="type-caption text-e2e-neutral-500">confirm to send it to the shop. the shop pays it.</p>
        </div>
      )}
      {failure && (
        <p role="alert" className="mt-e2e-1 type-body-s text-e2e-mint">
          {failure}
        </p>
      )}
    </section>
  );
}
