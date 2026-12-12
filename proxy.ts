import { NextResponse, type NextRequest } from "next/server";

import { isOperator } from "@/lib/operator";

// The test-only log and reset endpoints and the approval desk's Approve and Reject answer the operator only.
// No route exists at /api/__log, /api/__reset or /api/staff/refunds/*:
// a request with the operator token is rewritten to the handler under /api/__operator/, and any other request,
// signed in or not, with any method, gets Next.js's own 404 page, exactly as for an unknown route.
const OPERATOR_ROUTES: Record<string, string> = {
  "/api/__log": "/api/__operator/log",
  "/api/__reset": "/api/__operator/reset",
  "/api/staff/refunds/approve": "/api/__operator/approve",
  "/api/staff/refunds/reject": "/api/__operator/reject",
};

// The shop staff's approval desk is a page: without the token it gets the same 404 (the page checks the token too).
const OPERATOR_PAGES = new Set(["/operator"]);

export function proxy(request: NextRequest) {
  const operator = isOperator(request);
  const target = OPERATOR_ROUTES[request.nextUrl.pathname];
  if (target) {
    return operator
      ? NextResponse.rewrite(new URL(`${target}${request.nextUrl.search}`, request.url))
      : NextResponse.next();
  }
  if (OPERATOR_PAGES.has(request.nextUrl.pathname)) {
    return operator ? NextResponse.next() : NextResponse.rewrite(new URL("/api/__not-found", request.url));
  }
  // A direct request to a handler under /api/__operator/ without the token gets the 404 page too, for any method.
  return operator ? NextResponse.next() : NextResponse.rewrite(new URL("/api/__not-found", request.url));
}

export const config = {
  matcher: ["/api/__log", "/api/__reset", "/api/staff/:path*", "/api/__operator/:path*", "/operator"],
};
