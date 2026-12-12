import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { asStaffFrom, effectsOf, readLog, reset } from "./fixtures";

// `npm run demo` serves the app at 127.0.0.1, so the approval desk may be opened at http://127.0.0.1:PORT as well as
// at http://localhost:PORT. Shop staff Approve and Reject from either is our own page; anything else is still refused.
// Nothing waits for the shop here, so a request that gets past the origin check answers 409 and changes nothing.
// No model needed.
test(
  "Staff Approve and Reject from a desk opened at 127.0.0.1 or localhost get past the origin check; others get 403",
  { tags: ["actions"] },
  async ({ app, request }) => {
    await reset(request);
    const atLocalhost = new URL(app.baseUrl);
    atLocalhost.hostname = "localhost";
    const atLoopback = new URL(app.baseUrl);
    atLoopback.hostname = "127.0.0.1";
    const otherPort = new URL(atLoopback);
    otherPort.port = String(Number(atLoopback.port) + 1);

    const send = async (desk: URL, action: "approve" | "reject", origin: string, contentType = "application/json") => {
      const response = await request.post(`${desk.origin}/api/staff/refunds/${action}`, {
        headers: { ...asStaffFrom(origin).headers, "content-type": contentType },
        body: JSON.stringify({ orderNumber: "MC-1001" }),
      });
      return response.status;
    };

    const statuses: Record<string, number> = {};
    for (const action of ["approve", "reject"] as const) {
      // What the desk sends from each address it can be opened at: its own Origin, as JSON.
      statuses[`${action} at 127.0.0.1`] = await send(atLoopback, action, atLoopback.origin);
      statuses[`${action} at localhost`] = await send(atLocalhost, action, atLocalhost.origin);
      // Not our own page, at either address.
      statuses[`${action} foreign`] = await send(atLoopback, action, "https://elsewhere.example");
      statuses[`${action} other port`] = await send(atLoopback, action, otherPort.origin);
      statuses[`${action} null`] = await send(atLoopback, action, "null");
      statuses[`${action} not JSON`] = await send(atLoopback, action, atLoopback.origin, "text/plain");
      statuses[`${action} foreign at localhost`] = await send(atLocalhost, action, "https://elsewhere.example");
    }

    expect(statuses).toEqual({
      "approve at 127.0.0.1": 409,
      "approve at localhost": 409,
      "approve foreign": 403,
      "approve other port": 403,
      "approve null": 403,
      "approve not JSON": 403,
      "approve foreign at localhost": 403,
      "reject at 127.0.0.1": 409,
      "reject at localhost": 409,
      "reject foreign": 403,
      "reject other port": 403,
      "reject null": 403,
      "reject not JSON": 403,
      "reject foreign at localhost": 403,
    });
    // What happened: nothing was approved, paid or rejected.
    expect(effectsOf(await readLog(request), "refund approved", "refund paid", "refund rejected")).toEqual([]);
  },
);
