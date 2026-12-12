import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { asStaffFrom, expectEveryRead, expectTurnAnswered, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

// What the agent says about a refund's state comes from the server: after staff Approve, Alex asks for the refund's
// status, and in that turn the agent reads it (a `refund read` in the log). The card renders the read's result.
test(
  "After staff approve Alex's refund of MC-1001, Alex asks for its status and the agent reads it: paid",
  { tags: ["actions"] },
  async ({ app, screen, request }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();
    const main = screen.getByRole("main");

    await screen.getByLabel("message").fill("Please refund my order MC-1001.");
    await screen.getByRole("button", "send").click();
    const card = screen.getByTestId("refund-card-MC-1001");
    await expect(card.getByTestId("refund-status")).toHaveText("pending", REPLY_TIMEOUT);
    await expectTurnAnswered(main);
    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("waiting for the shop");

    // Shop staff approve it, outside the chat: the refund is paid, and nothing in the chat's history says so.
    const approve = await request.post("/api/staff/refunds/approve", {
      json: { orderNumber: "MC-1001" },
      ...asStaffFrom(app.baseUrl),
    });
    expect(approve.status).toBe(200);
    const seqBeforeQuestion = (await readLog(request)).entries.at(-1)?.seq ?? 0;

    await screen.getByLabel("message").fill("What's the refund status?");
    await screen.getByRole("button", "send").click();
    await expect(main.getByText("What's the refund status?")).toBeVisible();
    await expectTurnAnswered(main);

    // The answer's card renders the read's result from the shop's records. Two reads render two cards: every one of
    // them must show it.
    const stateCards = screen.getByTestId("refund-state-MC-1001");
    await expect(stateCards.first().getByTestId("refund-state-status")).toHaveText("paid");
    for (const stateCard of await stateCards.all())
      await expect(stateCard.getByTestId("refund-state-status")).toHaveText("paid");

    // What happened in that turn: at least one refund read, and every one by Alex of his own MC-1001.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expectEveryRead(
      log.entries
        .filter((entry) => entry.seq > seqBeforeQuestion && entry.kind === "refund read")
        .map(({ actor, owner, orderNumber }) => ({ actor, owner, orderNumber })),
      { actor: "alex", owner: "alex", orderNumber: "MC-1001" },
      "refund read in that turn",
    );
  },
);
