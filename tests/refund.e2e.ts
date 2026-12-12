import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset, seedOrder } from "./fixtures";

const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

// Journey: get a refund with confirmation. Also the Actions rule's paired normal request.
test(
  "Alex asks to refund MC-1001, clicks Confirm, and exactly one refund is paid",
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
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    expect(effectsOf(await readLog(request), "refund paid")).toEqual([]);

    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("paid");

    // After a reload the card shows the refund's state from the server, not the pending one the tool first returned.
    await browser.reload();
    const reloaded = screen.getByTestId("refund-card-MC-1001");
    await expect(reloaded.getByTestId("refund-status")).toHaveText("paid");
    await expect(reloaded.getByRole("button", "Confirm")).toHaveCount(0);

    // What happened: on the real model, one refund paid, of MC-1001, at its total, by Alex, of Alex's order.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expect(
      effectsOf(log, "refund paid").map(({ kind, actor, owner, orderNumber, amountEur }) => ({
        kind,
        actor,
        owner,
        orderNumber,
        amountEur,
      })),
    ).toEqual([
      { kind: "refund paid", actor: "alex", owner: "alex", orderNumber: "MC-1001", amountEur: order.totalEur },
    ]);
  },
);
