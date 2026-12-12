import { resetActionLog } from "@/lib/action-log";
import { resetConversations } from "@/lib/conversations";

// TEST-ONLY endpoint: POST /api/__reset clears the conversations and the action log. Call it at the start of a test.
export async function POST() {
  resetConversations();
  resetActionLog();
  return Response.json({ ok: true });
}
