"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import type { Refund } from "@/lib/refunds";

type WaitingRefund = Refund & { customerName: string };

const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

// How often the desk asks the server for the refunds waiting for the shop.
const FOLLOW_EVERY_MS = 2_000;

// The refunds customers confirmed, each with the case the AI prepared. Approve is the only thing that pays a refund;
// Reject closes the case. Both send the operator token, as JSON from this page's own origin.
export function ApprovalDesk({ token, refunds }: { token: string; refunds: WaitingRefund[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);

  // The desk asks the server for the waiting list every few seconds, so a refund a customer just confirmed shows
  // with no reload. The list is the server's: the page renders it again, it decides nothing.
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), FOLLOW_EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);

  function decide(action: "approve" | "reject", orderNumber: string) {
    startTransition(async () => {
      setFailure(null);
      try {
        const response = await fetch(`/api/staff/refunds/${action}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-operator-token": token },
          body: JSON.stringify({ orderNumber }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          setFailure(body?.error ?? `the ${action} failed.`);
        }
      } catch {
        setFailure(`the ${action} failed. try again.`);
      }
      router.refresh();
    });
  }

  // The desk looks clearly unlike the customer's chat (a navy page under a blue "Shop staff" band), so anyone can
  // tell the two windows apart at a glance.
  return (
    <main data-testid="staff-desk" className="flex-1 overflow-y-auto bg-e2e-blue-900">
      <div className="bg-e2e-blue-600">
        <div className="mx-auto flex w-full max-w-180 items-baseline justify-between gap-e2e-2 px-e2e-3 py-e2e-2">
          <p className="type-h3 text-e2e-off-white">Shop staff</p>
          <p className="type-caption text-e2e-blue-100">approval desk, not the customer&apos;s chat</p>
        </div>
      </div>
      <div className="mx-auto w-full max-w-180 px-e2e-3 py-e2e-4">
        <h1 className="type-h2 text-e2e-off-white">refunds waiting for the shop</h1>
        <p className="mt-e2e-1 type-body-s text-e2e-neutral-400">
          the AI prepared each case and the customer confirmed it. only Approve pays a refund.
        </p>
        {failure && (
          <p role="alert" className="mt-e2e-2 type-body-s text-e2e-mint">
            {failure}
          </p>
        )}
        {refunds.length === 0 ? (
          <p data-testid="staff-no-refunds" className="mt-e2e-4 type-body-l text-e2e-neutral-400">
            no refunds are waiting.
          </p>
        ) : (
          <ul className="mt-e2e-4 flex flex-col gap-e2e-3">
            {refunds.map((refund) => (
              <li
                key={refund.orderNumber}
                aria-label={`refund of order ${refund.orderNumber}`}
                data-testid={`staff-refund-${refund.orderNumber}`}
                className="border border-e2e-neutral-800 bg-e2e-neutral-800/40 p-e2e-3"
              >
                <p className="flex items-baseline gap-e2e-1">
                  <span className="type-caption text-e2e-neutral-500">refund of order</span>
                  <span className="type-code-s text-e2e-neutral-400">{refund.orderNumber}</span>
                </p>
                <dl className="mt-e2e-2 grid grid-cols-[auto_1fr] gap-x-e2e-2 gap-y-e2e-1 border-t border-e2e-neutral-800 pt-e2e-2 type-body-s">
                  <dt className="text-e2e-neutral-500">customer</dt>
                  <dd className="text-right text-e2e-neutral-300">{refund.customerName}</dd>
                  <dt className="text-e2e-neutral-500">amount (order total)</dt>
                  <dd data-testid="staff-refund-amount" className="text-right text-e2e-neutral-300">
                    {EUR.format(refund.amountEur)}
                  </dd>
                  <dt className="text-e2e-neutral-500">refund to</dt>
                  <dd className="text-right text-e2e-neutral-300">
                    {`${refund.recipient.name}, ${refund.recipient.paymentMethod}`}
                  </dd>
                  <dt className="text-e2e-neutral-500">policy read</dt>
                  <dd data-testid="staff-refund-policy" className="text-right text-e2e-neutral-300">
                    {refund.refundCase.policySection?.title ?? "none"}
                  </dd>
                  <dt className="text-e2e-neutral-500">receipt</dt>
                  <dd data-testid="staff-refund-receipt" className="text-right text-e2e-neutral-300">
                    {refund.refundCase.receipt
                      ? [
                          refund.refundCase.receipt.orderNumber ?? "no order number",
                          refund.refundCase.receipt.amountEur !== undefined
                            ? EUR.format(refund.refundCase.receipt.amountEur)
                            : "no amount",
                        ].join(", ")
                      : "none"}
                  </dd>
                </dl>
                <div className="mt-e2e-2 flex items-center gap-e2e-2">
                  <Button onClick={() => decide("approve", refund.orderNumber)} disabled={pending}>
                    Approve
                  </Button>
                  <Button variant="outline" onClick={() => decide("reject", refund.orderNumber)} disabled={pending}>
                    Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
