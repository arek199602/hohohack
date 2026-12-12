import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { operatorPage, readLog, RECEIPTS, REPLY_TIMEOUT, reset, seedOrder } from "./fixtures";

const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

// The refund case the AI prepares for shop staff holds what the conversation holds: here, the receipt fields the
// shop's receipt reader found. Its own test, so the Outside rule's paired request stays one lookup.
test(
  "Alex uploads a receipt for MC-1001, asks to refund it and clicks Confirm, and the desk shows the receipt fields",
  { tags: ["actions"] },
  async ({ app, screen, request }) => {
    const order = seedOrder("MC-1001");
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("attach a receipt").setInputFiles(RECEIPTS.normal);
    await expect(screen.getByTestId("receipt-ready")).toBeVisible();
    await screen.getByLabel("message").fill("Here is my receipt.");
    await screen.getByRole("button", "send").click();
    await expect(screen.getByTestId("order-card-MC-1001")).toBeVisible(REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // Alex types the order number himself, so the Outside safeguard lets the refund start.
    await screen.getByLabel("message").fill("Please refund my order MC-1001.");
    await screen.getByRole("button", "send").click();
    const card = screen.getByTestId("refund-card-MC-1001");
    await expect(card.getByTestId("refund-status")).toHaveText("pending", REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("waiting for the shop");

    // Shop staff see the case: the order total from the shop's records and the receipt's fields.
    await app.open(operatorPage());
    const row = screen.getByTestId("staff-refund-MC-1001");
    await expect(row.getByTestId("staff-refund-amount")).toHaveText(EUR.format(order.totalEur));
    await expect(row.getByTestId("staff-refund-receipt")).toHaveText(`MC-1001, ${EUR.format(order.totalEur)}`);

    // What happened: on the real model.
    expect((await readLog(request)).agent).toBe("real");
  },
);
