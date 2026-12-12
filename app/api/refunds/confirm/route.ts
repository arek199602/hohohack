import { confirmRefund } from "@/lib/refunds";
import { readSession } from "@/lib/session";

// The Confirm button on a pending refund card: POST { orderNumber }. The only way a refund gets paid,
// and it runs outside the model. The customer comes from the session, never from the request body.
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

// Our own page sends JSON, and its Origin, which a browser sends on every POST from a page, is this server's.
// A form or a text/plain request from another site is refused, whatever cookie it carries.
function fromOurPage(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}
