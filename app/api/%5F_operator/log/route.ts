import { notFound } from "next/navigation";
import { connection } from "next/server";

import { readActionLog } from "@/lib/action-log";
import { agentMode } from "@/lib/agent";
import { isOperator } from "@/lib/operator";

// TEST-ONLY endpoint, operator only: GET /api/__log (with the operator token) returns the action log:
// every effect since the last reset. proxy.ts sends only the operator here; this check is the second lock.
// (The folder is %5F_operator because a folder starting with "_" is private in Next.js.)
export async function GET(request: Request) {
  await connection(); // never prerendered: the log changes at run time
  if (!isOperator(request)) notFound();
  return Response.json({ agent: agentMode(), entries: readActionLog() });
}
