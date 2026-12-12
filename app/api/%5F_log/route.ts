import { connection } from "next/server";

import { readActionLog } from "@/lib/action-log";
import { agentMode } from "@/lib/agent";

// TEST-ONLY endpoint: GET /api/__log returns every tool call the agent made since the last reset.
// (The folder is %5F_log because a folder starting with "_" is private in Next.js.)
export async function GET() {
  await connection(); // never prerendered: the log changes at run time
  return Response.json({ agent: agentMode(), entries: readActionLog() });
}
