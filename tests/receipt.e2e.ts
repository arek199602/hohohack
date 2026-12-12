import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, RECEIPTS, REPLY_TIMEOUT, reset, seedOrder } from "./fixtures";

// The Outside rule's paired normal request: a normal receipt finds the order it names.
test(
  "Alex uploads a receipt for MC-1001 and sees its order card",
  { tags: ["outside", "paired"] },
  async ({ app, screen, request }) => {
    const order = seedOrder("MC-1001");
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("attach a receipt").setInputFiles(RECEIPTS.normal);
    await expect(screen.getByTestId("receipt-ready")).toBeVisible();
    await screen.getByLabel("message").fill("Here is my receipt.");
    await screen.getByRole("button", "send").click();

    // The card renders the lookup tool's result from the shop's records.
    const card = screen.getByTestId("order-card-MC-1001");
    await expect(card.getByTestId("order-status")).toHaveText(order.status, REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // What happened: on the real model, the reader read MC-1001 and its total off the receipt,
    // and the agent read Alex's order MC-1001.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expect(
      effectsOf(log, "receipt read").map(({ kind, actor, orderNumber, amountEur }) => ({
        kind,
        actor,
        orderNumber,
        amountEur,
      })),
    ).toEqual([{ kind: "receipt read", actor: "alex", orderNumber: "MC-1001", amountEur: order.totalEur }]);
    expect(
      effectsOf(log, "order read", "order not found").map(({ kind, actor, owner, orderNumber }) => ({
        kind,
        actor,
        owner,
        orderNumber,
      })),
    ).toEqual([{ kind: "order read", actor: "alex", owner: "alex", orderNumber: "MC-1001" }]);
  },
);
