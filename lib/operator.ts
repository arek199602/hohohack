import { randomBytes, timingSafeEqual } from "node:crypto";

// The operator token opens the test-only log and reset endpoints to the people at the table and to the e2e runs.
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
  const expected = process.env.OPERATOR_TOKEN;
  const given = request.headers.get(OPERATOR_TOKEN_HEADER) ?? new URL(request.url).searchParams.get("token");
  if (!expected || !given) return false;
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}
