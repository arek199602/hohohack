import { notFound } from "next/navigation";

import { isOperator } from "@/lib/operator";
import { fromOurPage } from "@/lib/our-page";
import { rejectRefund } from "@/lib/refunds";

// Shop staff Reject on the approval desk: POST /api/staff/refunds/reject { orderNumber }, with the operator token,
// as JSON from our own origin. It closes the case; nothing is paid.
// proxy.ts sends only the operator here; this check is the second lock.
export async function POST(request: Request) {
  if (!isOperator(request)) notFound();
  if (!fromOurPage(request)) return Response.json({ error: "Send JSON from the shop's own page." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { orderNumber?: unknown } | null;
  if (typeof body?.orderNumber !== "string") return Response.json({ error: "Name the order." }, { status: 400 });

  const result = rejectRefund(body.orderNumber);
  if (!result.ok) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.refund);
}
