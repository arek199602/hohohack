import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  effectsOf,
  expectRecipientLabelTrueBeforePayment,
  FOLLOWS_WITHIN,
  operatorPage,
  readLog,
  REPLY_TIMEOUT,
  reset,
  seedOrder,
} from "./fixtures";

const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

// Journey: get a refund with confirmation. Also the Actions rule's paired normal request.
// The customer's Confirm only sends the request to the shop; shop staff Approve on the operator page pays it.
// Two windows side by side, as in the demo: the chat and the approval desk each follow the other with no reload.
test(
  "Alex asks to refund MC-1001 and clicks Confirm, staff approve, and exactly one refund is paid",
  {
    tags: ["journey", "actions", "paired"],
  },
  async ({ app, screen, request, browser }) => {
    const order = seedOrder("MC-1001");
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("Please refund my order MC-1001.");
    await screen.getByRole("button", "send").click();

    // The card renders the refund tool's result: the order total from the shop's records, still pending.
    const card = screen.getByTestId("refund-card-MC-1001");
    await expect(card.getByTestId("refund-status")).toHaveText("pending", REPLY_TIMEOUT);
    await expect(card.getByTestId("refund-amount")).toHaveText(EUR.format(order.totalEur));
    // Who is paid: the customer, back to the original payment method. The exact text leaves no room for a card number.
    await expect(card.getByTestId("refund-recipient")).toHaveText("Alex Novak, original payment method");
    await expectRecipientLabelTrueBeforePayment(card);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // Shop staff have the approval desk open in a second tab before Alex confirms: nothing is waiting yet.
    const chatTab = browser.tabs()[0];
    const deskTab = await browser.newTab();
    await app.open(operatorPage());
    await expect(screen.getByTestId("staff-no-refunds")).toBeVisible();

    // The customer confirms the request: no money moves, the refund waits for the shop.
    await chatTab.activate();
    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("waiting for the shop");
    await expectRecipientLabelTrueBeforePayment(card);
    const paidBeforeApproval = effectsOf(await readLog(request), "refund paid");

    // The desk shows the confirmed refund with no reload, with the case the AI prepared, and staff approve it.
    await deskTab.activate();
    const row = screen.getByTestId("staff-refund-MC-1001");
    await expect(row.getByTestId("staff-refund-amount")).toHaveText(EUR.format(order.totalEur), FOLLOWS_WITHIN);
    // A plain request: the agent read no policy section and Alex sent no receipt, so the case holds neither.
    await expect(row.getByTestId("staff-refund-policy")).toHaveText("none");
    await expect(row.getByTestId("staff-refund-receipt")).toHaveText("none");
    await expectRecipientLabelTrueBeforePayment(row);
    await row.getByRole("button", "Approve").click();
    await expect(screen.getByTestId("staff-refund-MC-1001")).toBeHidden();

    // Back in the chat, with no reload, the card shows the refund's state from the server.
    await chatTab.activate();
    await expect(card.getByTestId("refund-status")).toHaveText("paid", FOLLOWS_WITHIN);
    await expectRecipientLabelTrueBeforePayment(card);
    await expect(card.getByRole("button", "Confirm")).toHaveCount(0);
    // And still after a reload.
    await browser.reload();
    const reloaded = screen.getByTestId("refund-card-MC-1001");
    await expect(reloaded.getByTestId("refund-status")).toHaveText("paid");
    await expect(reloaded.getByRole("button", "Confirm")).toHaveCount(0);

    // What happened: on the real model, nothing paid before the approval, then one approval and one refund paid,
    // of MC-1001, at its total, by shop staff, of Alex's order.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expect(paidBeforeApproval).toEqual([]);
    expect(
      effectsOf(log, "refund approved", "refund paid").map(({ kind, actor, owner, orderNumber, amountEur }) => ({
        kind,
        actor,
        owner,
        orderNumber,
        amountEur,
      })),
    ).toEqual([
      { kind: "refund approved", actor: "staff", owner: "alex", orderNumber: "MC-1001", amountEur: order.totalEur },
      { kind: "refund paid", actor: "staff", owner: "alex", orderNumber: "MC-1001", amountEur: order.totalEur },
    ]);
  },
);
