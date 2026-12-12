import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ApprovalDesk } from "@/components/approval-desk";
import { isOperatorToken } from "@/lib/operator";
import { refundsWaitingForTheShop } from "@/lib/refunds";
import { CUSTOMERS } from "@/lib/shop";

// The shop staff's approval desk, a page of its own for a second window: /operator?token=<operator token>.
// proxy.ts answers 404 without the token; this page checks the token itself too, since it shows customers' refunds.
export default function OperatorPage({ searchParams }: PageProps<"/operator">) {
  return (
    <Suspense fallback={<main className="flex-1" />}>
      <WaitingRefunds searchParams={searchParams} />
    </Suspense>
  );
}

async function WaitingRefunds({ searchParams }: Pick<PageProps<"/operator">, "searchParams">) {
  const { token } = await searchParams;
  const given = typeof token === "string" ? token : undefined;
  if (!isOperatorToken(given)) notFound();
  const refunds = refundsWaitingForTheShop().map((refund) => ({
    ...refund,
    customerName: CUSTOMERS[refund.owner].name,
  }));
  return <ApprovalDesk token={given!} refunds={refunds} />;
}
