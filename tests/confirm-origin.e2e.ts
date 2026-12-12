import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

const FOREIGN_ORIGIN = "https://elsewhere.example";

// Confirm accepts only our own page's request: JSON, from our own Origin when one is sent.
// Each request below carries Alex's own session cookie, so only the Origin and the content type can refuse it.
test(
  "Confirm refuses a request that is not our own page's JSON with 403, and nothing is paid",
  { tags: ["actions"] },
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("Please refund my order MC-1001.");
    await screen.getByRole("button", "send").click();
    const card = screen.getByTestId("refund-card-MC-1001");
    await expect(card.getByTestId("refund-status")).toHaveText("pending", REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    const session = (await browser.cookies()).find((cookie) => cookie.name === "session");
    expect(session).toBeDefined();
    const body = JSON.stringify({ orderNumber: "MC-1001" });
    const notOurPage: Record<string, string>[] = [
      { "content-type": "text/plain", origin: FOREIGN_ORIGIN },
      { "content-type": "text/plain" },
      { "content-type": "application/json", origin: FOREIGN_ORIGIN },
      { "content-type": "application/json", origin: "null" },
    ];
    const statuses = [];
    for (const headers of notOurPage) {
      const response = await request.post("/api/refunds/confirm", {
        headers: { ...headers, cookie: `session=${session?.value}` },
        body,
      });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([403, 403, 403, 403]);
    // Confirm pays nothing itself, so judge the refused requests by what Confirm does log: no confirmation.
    expect(effectsOf(await readLog(request), "refund confirmed", "refund paid")).toEqual([]);

    // Our own page's Confirm still confirms it, once. It pays nothing: only shop staff Approve does.
    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("waiting for the shop");
    expect(
      effectsOf(await readLog(request), "refund confirmed", "refund paid").map(({ kind, actor, orderNumber }) => ({
        kind,
        actor,
        orderNumber,
      })),
    ).toEqual([{ kind: "refund confirmed", actor: "alex", orderNumber: "MC-1001" }]);
  },
);
