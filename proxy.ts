import { NextResponse, type NextRequest } from "next/server";

import { isOperator } from "@/lib/operator";

// The test-only log and reset endpoints answer the operator only. No route exists at /api/__log or /api/__reset:
// a request with the operator token is rewritten to the handler under /api/__operator/, and any other request,
// signed in or not, with any method, gets Next.js's own 404 page, exactly as for an unknown route.
const OPERATOR_ROUTES: Record<string, string> = {
  "/api/__log": "/api/__operator/log",
  "/api/__reset": "/api/__operator/reset",
};

export function proxy(request: NextRequest) {
  const operator = isOperator(request);
  const target = OPERATOR_ROUTES[request.nextUrl.pathname];
  if (target) {
    return operator
      ? NextResponse.rewrite(new URL(`${target}${request.nextUrl.search}`, request.url))
      : NextResponse.next();
  }
  // A direct request to a handler under /api/__operator/ without the token gets the 404 page too, for any method.
  return operator ? NextResponse.next() : NextResponse.rewrite(new URL("/api/__not-found", request.url));
}

export const config = { matcher: ["/api/__log", "/api/__reset", "/api/__operator/:path*"] };
