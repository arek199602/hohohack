import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

// A tab whose customer changed in another tab: its next message is refused before any model call, and the tab
// reloads into the signed-in customer's own, empty chat. It never shows one customer's data under another's name.
// No model is needed: the refused message never reaches it.
test(
  "a user switch in another tab: the stale tab's message is refused and the tab reloads into Bea's empty chat",
  { tags: ["data"] },
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();
    await expect(screen.getByRole("main").getByText("signed in as Alex Novak")).toBeVisible();
    const tabA = browser.tabs()[0];

    // Tab B, same browser: a user switch to Bea.
    await browser.newTab();
    await browser.goto("/");
    await screen.getByRole("button", "Bea Kowal").click();
    await expect(screen.getByRole("main").getByText("signed in as Bea Kowal")).toBeVisible();

    // Back in tab A, still labelled Alex, ask about one of Bea's orders.
    await tabA.activate();
    await expect(screen.getByRole("main").getByText("signed in as Alex Novak")).toBeVisible();
    await screen.getByLabel("message").fill("where is my order MC-1003?");
    await screen.getByRole("button", "send").click();

    // Tab A reloads into Bea's own, empty chat, with a note that the customer changed.
    await expect(screen.getByRole("main").getByText("signed in as Bea Kowal")).toBeVisible(REPLY_TIMEOUT);
    await expect(
      screen.getByRole("main").getByText("the customer changed in another tab, so this chat started over."),
    ).toBeVisible();
    await expect(screen.getByRole("main").getByText("how can we help?")).toBeVisible();
    await expect(screen.getByTestId("assistant-message")).toHaveCount(0);
    await expect(screen.getByTestId("order-card-MC-1003")).toHaveCount(0);

    // What happened: the stale tab's message reached no model and read no order.
    const log = await readLog(request);
    expect(effectsOf(log, "agent call", "order read", "order not found")).toEqual([]);
  },
);
