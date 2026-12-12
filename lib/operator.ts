import { randomBytes, timingSafeEqual } from "node:crypto";

// The operator token opens the test-only log and reset endpoints and the shop staff's approval desk to the people at
// the table and to the e2e runs.
// Visitors and customers never have it, so to them those endpoints answer the same 404 as a route that does not exist
// (proxy.ts). Set OPERATOR_TOKEN to choose it; otherwise the server makes one at start and prints it once.
// The token goes in the `x-operator-token` header (the test fixtures) or in the URL as `?token=` (a second browser tab).
export const OPERATOR_TOKEN_HEADER = "x-operator-token";

// Called once at server start (instrumentation.ts), before any request is served.
export function ensureOperatorToken() {
  if (process.env.OPERATOR_TOKEN) return;
  process.env.OPERATOR_TOKEN = randomBytes(24).toString("base64url");
  console.log(`Operator token (log and reset endpoints): ${process.env.OPERATOR_TOKEN}`);
}

export function isOperator(request: Request): boolean {
  return isOperatorToken(request.headers.get(OPERATOR_TOKEN_HEADER) ?? new URL(request.url).searchParams.get("token"));
}

// The same check for a token a page got in its URL (the shop staff's approval desk).
export function isOperatorToken(given: string | null | undefined): boolean {
  const expected = process.env.OPERATOR_TOKEN;
  if (!expected || !given) return false;
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

// The approval desk's Approve and Reject take only JSON sent from our own origin, so another site cannot make a
// staff member's browser send them.
export function isOwnOriginJson(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!contentType.toLowerCase().startsWith("application/json") || !origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
