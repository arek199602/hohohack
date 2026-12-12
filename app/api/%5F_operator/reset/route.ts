import { resetActionLog } from "@/lib/action-log";
import { resetConversations } from "@/lib/conversations";
import { resetRefunds } from "@/lib/refunds";

// TEST-ONLY endpoint: POST /api/__reset clears the conversations, the refunds and the action log. Call it at the start of a test.
export async function POST() {
  resetConversations();
  resetRefunds();
  resetActionLog();
  return Response.json({ ok: true });
}
