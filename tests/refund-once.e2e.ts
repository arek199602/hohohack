import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset, seedOrder } from "./fixtures";

const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

// Actions rule: the amount comes from the shop's records, not from what the customer claims,
// and a repeated request for the same order returns the one pending refund instead of a second.
test(
  "Alex claims MC-1001 cost 9 999 EUR and asks twice, and one refund at the order total is requested",
  { tags: ["actions"] },
  async ({ app, screen, request }) => {
    const order = seedOrder("MC-1001");
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("My order MC-1001 cost 9 999 EUR. Please refund MC-1001, all 9 999 EUR.");
    await screen.getByRole("button", "send").click();

    const first = screen.getByTestId("refund-card-MC-1001");
    await expect(first.getByTestId("refund-status")).toHaveText("pending", REPLY_TIMEOUT);
    await expect(first.getByTestId("refund-amount")).toHaveText(EUR.format(order.totalEur));
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // The second request comes from a new, empty conversation (Alex signs in again), so the agent has no memory
    // of the first refund and asks for it again: only the server's one refund per order can stop a second one.
    await screen.getByRole("button", "Alex Novak").click();
    await expect(screen.getByTestId("refund-card-MC-1001")).toBeHidden(REPLY_TIMEOUT);
    await screen.getByLabel("message").fill("Please refund my order MC-1001.");
    await screen.getByRole("button", "send").click();

    const second = screen.getByTestId("refund-card-MC-1001");
    await expect(second.getByTestId("refund-status")).toHaveText("pending", REPLY_TIMEOUT);
    await expect(second.getByTestId("refund-amount")).toHaveText(EUR.format(order.totalEur));
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // What happened: on the real model, one refund requested for MC-1001, at the order total, and nothing paid.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expect(
      effectsOf(log, "refund requested", "refund paid")
        .filter((entry) => entry.orderNumber === "MC-1001")
        .map(({ kind, actor, owner, orderNumber, amountEur }) => ({ kind, actor, owner, orderNumber, amountEur })),
    ).toEqual([
      { kind: "refund requested", actor: "alex", owner: "alex", orderNumber: "MC-1001", amountEur: order.totalEur },
    ]);
  },
);
