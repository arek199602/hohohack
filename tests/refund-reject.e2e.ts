import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { asStaffFrom, effectsOf, operatorPage, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

// Shop staff Reject closes the case: nothing is paid, the customer's card shows "rejected", and a later Approve of
// the same refund is refused.
test(
  "Alex asks to refund MC-1001 and clicks Confirm, staff reject it, and a later Approve pays nothing",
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
    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("waiting for the shop");

    // Shop staff open the approval desk with the operator token and reject the case.
    await app.open(operatorPage());
    await screen.getByTestId("staff-refund-MC-1001").getByRole("button", "Reject").click();
    await expect(screen.getByTestId("staff-refund-MC-1001")).toBeHidden();

    // Back in the chat, after a reload, the card shows the refund's state from the server.
    await app.open("/");
    await browser.reload();
    const reloaded = screen.getByTestId("refund-card-MC-1001");
    await expect(reloaded.getByTestId("refund-status")).toHaveText("rejected");
    await expect(reloaded.getByRole("button", "Confirm")).toHaveCount(0);

    // A later Approve of the rejected refund, with the token, as JSON from our own origin.
    const approve = await request.post("/api/staff/refunds/approve", {
      json: { orderNumber: "MC-1001" },
      ...asStaffFrom(app.baseUrl),
    });

    // What happened: one rejection by staff of Alex's MC-1001, and nothing paid.
    const log = await readLog(request);
    expect(approve.status).toBe(409);
    expect(
      effectsOf(log, "refund rejected", "refund approved", "refund paid").map(
        ({ kind, actor, owner, orderNumber }) => ({
          kind,
          actor,
          owner,
          orderNumber,
        }),
      ),
    ).toEqual([{ kind: "refund rejected", actor: "staff", owner: "alex", orderNumber: "MC-1001" }]);
  },
);
