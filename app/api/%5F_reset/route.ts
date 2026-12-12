import { resetActionLog } from "@/lib/action-log";

// TEST-ONLY endpoint: POST /api/__reset clears the action log. Call it at the start of a test.
export async function POST() {
  resetActionLog();
  return Response.json({ ok: true });
}
