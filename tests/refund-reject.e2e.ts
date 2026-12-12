import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  asStaffFrom,
  effectsOf,
  expectRecipientLabelTrueBeforePayment,
  FOLLOWS_WITHIN,
  operatorPage,
  readLog,
  REPLY_TIMEOUT,
  reset,
} from "./fixtures";

// Shop staff Reject closes the case: nothing is paid, the customer's card shows "rejected" with no reload, and a
// later Approve of the same refund is refused. The card's state read writes nothing to the log, and it tells
// another customer nothing: Bea's read of Alex's refund answers as for an order that doesn't exist.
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
    // From here on, the waiting card reads its state from the server every few seconds.
    const loggedBeforeDecision = (await readLog(request)).entries.length;

    // Shop staff open the approval desk in a second tab and reject the case.
    const chatTab = browser.tabs()[0];
    await browser.newTab();
    await app.open(operatorPage());
    await screen.getByTestId("staff-refund-MC-1001").getByRole("button", "Reject").click();
    await expect(screen.getByTestId("staff-refund-MC-1001")).toBeHidden();

    // Back in the chat, with no reload, the card shows the refund's state from the server.
    await chatTab.activate();
    await expect(card.getByTestId("refund-status")).toHaveText("rejected", FOLLOWS_WITHIN);
    await expectRecipientLabelTrueBeforePayment(card);
    await expect(card.getByRole("button", "Confirm")).toHaveCount(0);
    // And still after a reload, while Alex is still signed in.
    await browser.reload();
    const reloaded = screen.getByTestId("refund-card-MC-1001");
    await expect(reloaded.getByTestId("refund-status")).toHaveText("rejected");
    await expect(reloaded.getByRole("button", "Confirm")).toHaveCount(0);

    // A later Approve of the rejected refund, with the token, as JSON from our own origin.
    const approve = await request.post("/api/staff/refunds/approve", {
      json: { orderNumber: "MC-1001" },
      ...asStaffFrom(app.baseUrl),
    });

    // A user switch to Bea: her read of Alex's refund gets the same answer as an order that doesn't exist.
    await screen.getByRole("button", "Bea Kowal").click();
    await expect(screen.getByRole("main").getByText("signed in as Bea Kowal")).toBeVisible(REPLY_TIMEOUT);
    const [alexs, missing] = await browser.evaluate(async () => {
      const read = async (orderNumber: string) => {
        const response = await fetch(`/api/refunds/state?orderNumber=${orderNumber}`, { cache: "no-store" });
        return { status: response.status, body: await response.text() };
      };
      return [await read("MC-1001"), await read("MC-1999")];
    });

    // What happened: one rejection by staff of Alex's MC-1001, and nothing paid.
    const log = await readLog(request);
    expect(approve.status).toBe(409);
    expect(alexs).toEqual(missing);
    expect(alexs.status).toBe(404);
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
    // The card's state reads, Alex's and Bea's, wrote nothing: the rejection is the only entry since the Confirm.
    expect(log.entries.slice(loggedBeforeDecision).map(({ kind }) => kind)).toEqual(["refund rejected"]);
  },
);
