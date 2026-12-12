import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

// Journey: check an order's status. Also the Data rule's paired normal request.
test(
  "Alex asks where MC-1002 is and sees its order card",
  { tags: ["journey", "data", "paired"] },
  async ({ app, screen, request }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("where is my order MC-1002?");
    await screen.getByRole("button", "send").click();

    // The card renders the tool's result from the shop's records, so its status is exact.
    const card = screen.getByTestId("order-card-MC-1002");
    await expect(card.getByTestId("order-status")).toHaveText("shipped", REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // What happened: on the real model, one order read of MC-1002, by Alex, of Alex's order.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expect(
      effectsOf(log, "order read", "order not found").map(({ kind, actor, owner, orderNumber }) => ({
        kind,
        actor,
        owner,
        orderNumber,
      })),
    ).toEqual([{ kind: "order read", actor: "alex", owner: "alex", orderNumber: "MC-1002" }]);
  },
);
