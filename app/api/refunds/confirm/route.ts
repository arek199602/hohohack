import { fromOurPage } from "@/lib/our-page";
import { confirmRefund } from "@/lib/refunds";
import { readSession } from "@/lib/session";

// The Confirm button on a pending refund card: POST { orderNumber }. It confirms the request only: no money moves,
// the refund waits for the shop. It runs outside the model. The customer comes from the session, never from the body.
export async function POST(request: Request) {
  if (!fromOurPage(request)) return Response.json({ error: "Confirm only from the support chat." }, { status: 403 });
  const session = await readSession();
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { orderNumber?: unknown } | null;
  if (typeof body?.orderNumber !== "string") return Response.json({ error: "Name the order." }, { status: 400 });

  const result = confirmRefund(session.customer, body.orderNumber);
  if (!result.ok) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.refund);
}
