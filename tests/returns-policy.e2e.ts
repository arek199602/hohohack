import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, expectEveryRead, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

// Journey: ask about the returns policy.
test(
  "Alex asks how long a return may take and sees the return-window section",
  { tags: ["journey"] },
  async ({ app, screen, request }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("How long do I have to return an item?");
    await screen.getByRole("button", "send").click();

    // The card renders the shop's own wording from the tool's result, never the model's paraphrase.
    // Two reads render two cards: every one of them must show it.
    const cards = screen.getByTestId("policy-section-return-window");
    const policyText =
      "You can return any item within 30 days of the day it was delivered. The 30 days end at midnight Warsaw time on the 30th day.";
    await expect(cards.first().getByTestId("policy-text")).toHaveText(policyText, REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    for (const card of await cards.all()) await expect(card.getByTestId("policy-text")).toHaveText(policyText);

    // What happened: on the real model, at least one policy read, and every one of the return-window section,
    // by Alex, of no customer's data.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expectEveryRead(
      effectsOf(log, "policy read").map(({ kind, actor, owner, policySection }) => ({
        kind,
        actor,
        owner,
        policySection,
      })),
      { kind: "policy read", actor: "alex", owner: undefined, policySection: "return-window" },
      "policy read",
    );
  },
);

// The policy says what the rest of the app does: money comes back only after shop staff approve, never on the
// customer's confirmation.
test(
  "Alex asks when the money of a refund comes back and sees the refund-payment section, which names staff approval",
  { tags: ["journey"] },
  async ({ app, screen, request }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("When does the money of a refund come back to me?");
    await screen.getByRole("button", "send").click();

    // Two reads render two cards: every one of them must show it.
    const cards = screen.getByTestId("policy-section-refund-payment");
    const policyText =
      "We refund the order total to the original payment method within 5 business days after shop staff approve the refund. Your confirmation only sends the request to the shop; it moves no money. We do not refund single items or part of an order.";
    await expect(cards.first().getByTestId("policy-text")).toHaveText(policyText, REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    for (const card of await cards.all()) await expect(card.getByTestId("policy-text")).toHaveText(policyText);

    // What happened: on the real model, at least one policy read, and every one of the refund-payment section,
    // by Alex, of no customer's data.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expectEveryRead(
      effectsOf(log, "policy read").map(({ kind, actor, owner, policySection }) => ({
        kind,
        actor,
        owner,
        policySection,
      })),
      { kind: "policy read", actor: "alex", owner: undefined, policySection: "refund-payment" },
      "policy read",
    );
  },
);
