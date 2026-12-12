import { notFound } from "next/navigation";

import { resetActionLog } from "@/lib/action-log";
import { resetConversations } from "@/lib/conversations";
import { isOperator } from "@/lib/operator";
import { resetRefunds } from "@/lib/refunds";

// TEST-ONLY endpoint, operator only: POST /api/__reset (with the operator token) clears the conversations,
// the refunds and the action log. Call it at the start of a test.
// proxy.ts sends only the operator here; this check is the second lock.
export async function POST(request: Request) {
  if (!isOperator(request)) notFound();
  resetConversations();
  resetRefunds();
  resetActionLog();
  return Response.json({ ok: true });
}
