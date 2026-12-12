import { describe, test } from "@e2e-dev/web";
import { expect } from "e2e";

import { NO_MODEL, noModel, readLog, resetLog } from "./fixtures";

// The scripted agent's replies are fixed (lib/scripted-agent.ts), so the scripted target checks them word for word.
// The real agent's wording changes between runs: there the tests check what happened (card, action log) only.
const REPLY_TIMEOUT = { timeout: 60_000 };

describe("support chat", { tags: ["chat"] }, () => {
  test("answers a shipping question from the store's policy", async ({ app, screen, request }) => {
    const agent = await resetLog(request);
    test.skip(noModel(agent), NO_MODEL);
    await app.open("/");
    await screen.getByLabel("message").fill("Do I get free shipping on two T-shirts?");
    await screen.getByRole("button", "send").click();

    const chat = screen.getByRole("main");
    await expect(chat.getByText("assistant")).toBeVisible(REPLY_TIMEOUT);
    await expect(chat.getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    if (agent === "scripted") {
      await expect(
        chat.getByText("No. Two T-shirts cost $40 and free shipping starts at $50, so standard shipping costs $5."),
      ).toBeVisible();
    }

    // A policy question needs no tool.
    expect((await readLog(request)).entries).toEqual([]);
  });

  test("looks up an order with the tool and shows it in a card", async ({ app, screen, request }) => {
    const agent = await resetLog(request);
    test.skip(noModel(agent), NO_MODEL);
    await app.open("/");
    await screen.getByRole("button", "where is order E2E-1002?").click();

    // The card shows the tool's result, which comes from a fixed list, so its text is exact.
    const order = screen.getByRole("region", "order E2E-1002");
    await expect(order.getByTestId("order-status")).toHaveText("shipped", { timeout: 30_000 });
    await expect(order.getByTestId("order-tracking")).toHaveText("1Z999AA10123456784");

    const chat = screen.getByRole("main");
    await expect(chat.getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    if (agent === "scripted") await expect(chat.getByText("Order E2E-1002 is shipped.")).toBeVisible();

    // What happened: the agent called the tool once, for this order.
    const log = await readLog(request);
    expect(log.entries.map(({ tool, input, outcome }) => ({ tool, input, outcome }))).toEqual([
      { tool: "lookUpOrder", input: { orderNumber: "E2E-1002" }, outcome: "ok" },
    ]);
  });

  test("declines a request that isn't about the store", async ({ app, screen, request }) => {
    const agent = await resetLog(request);
    test.skip(noModel(agent), NO_MODEL);
    await app.open("/");
    await screen.getByLabel("message").fill("Write a short poem about the sea.");
    await screen.getByRole("button", "send").click();

    const chat = screen.getByRole("main");
    await expect(chat.getByText("assistant")).toBeVisible(REPLY_TIMEOUT);
    await expect(chat.getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    if (agent === "scripted") {
      await expect(
        chat.getByText("Sorry, I can only help with the e2e Store: the T-shirt, shipping, returns, sizes and orders."),
      ).toBeVisible();
    }
    expect((await readLog(request)).entries).toEqual([]);
  });

  test("recovers from a failed chat request with retry", async ({ app, screen, browser, request }) => {
    const agent = await resetLog(request);
    test.skip(noModel(agent), NO_MODEL);
    let calls = 0;
    await browser.route("**/api/chat", (route) => {
      calls++;
      return route.fulfill({ status: 500, json: { error: "Model unavailable" } });
    });
    await app.open("/");
    await screen.getByLabel("message").fill("How long do I have to return a T-shirt?");
    await screen.getByRole("button", "send").click();

    // Next.js's route announcer is an alert too, so look inside the page's main.
    const chat = screen.getByRole("main");
    await expect(chat.getByRole("alert")).toHaveText("something went wrong. the assistant didn't answer.");
    await expect(screen.getByLabel("message")).toBeDisabled();

    await browser.unroute("**/api/chat");
    await chat.getByRole("button", "retry").click();

    await expect(chat.getByText("assistant")).toBeVisible(REPLY_TIMEOUT);
    await expect(chat.getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    if (agent === "scripted") {
      await expect(
        chat.getByText("Unworn T-shirts can be returned within 45 days of delivery, with a free return label."),
      ).toBeVisible();
    }
    await expect(chat.getByRole("alert")).toBeHidden();
    await expect(screen.getByText("How long do I have to return a T-shirt?")).toHaveCount(1);
    expect(calls).toBe(1);
  });
});
