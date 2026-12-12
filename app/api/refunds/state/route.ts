import { refundStateOf } from "@/lib/refunds";
import { readSession } from "@/lib/session";

// A waiting refund card asks this every few seconds: GET ?orderNumber=MC-1001 gives { orderNumber, status }.
// The customer comes from the session, never from the request. Another customer's refund and a missing one get
// the same 404. It only reads: nothing is logged, paid, approved or rejected.
export async function GET(request: Request) {
  const session = await readSession();
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  const orderNumber = new URL(request.url).searchParams.get("orderNumber");
  const state = orderNumber ? refundStateOf(session.customer, orderNumber) : null;
  if (!state) return Response.json({ error: "No refund for this order." }, { status: 404 });
  return Response.json(state, { headers: { "cache-control": "no-store" } });
}
