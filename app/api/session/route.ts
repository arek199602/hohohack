import { isCustomerId } from "@/lib/shop";
import { startSession } from "@/lib/session";

// The demo sign-in picker: POST { customer: "alex" | "bea" }, no password.
// Each sign-in, a user switch included, starts a new, empty conversation.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { customer?: unknown } | null;
  if (!isCustomerId(body?.customer)) return Response.json({ error: "Unknown customer." }, { status: 400 });
  return Response.json(await startSession(body.customer));
}
