import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

const NOTE = "the customer changed in another tab, so this chat started over.";
const TURN_ERROR = "something went wrong. the assistant didn't answer.";

// The message box is never left locked after a user switch in the same tab.
// A message the old chat sends after the session became Bea's, but before the page reloaded, gets 409:
// the page reloads into Bea's own chat with the note, the box takes input, and Bea's next message is hers.
// The reload is held until the 409 has come back, so the race happens on every run.
test(
  "a message sent while a user switch reloads the page: 409, then Bea's chat with the note and an open message box",
  { tags: ["data", "switch"] },
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();
    await expect(screen.getByRole("main").getByText("signed in as Alex Novak")).toBeVisible();

    // Hold every page reload (Next.js fetches the server's render with ?_rsc=) until the gate opens.
    // Prefetches go through: they render nothing.
    const reloads: string[] = [];
    let openGate = () => {};
    const gate = new Promise<void>((resolve) => (openGate = resolve));
    await browser.route(/[?&]_rsc=/, async (route) => {
      if (route.request.headers["next-router-prefetch"]) return route.continue();
      reloads.push(route.request.url);
      await gate;
      await route.continue();
    });

    // The user switch: the session is Bea's now, but the page still shows Alex's chat.
    await screen.getByRole("button", "Bea Kowal").click();
    await expect.poll(() => reloads.length).toBe(1);
    await expect(screen.getByRole("main").getByText("signed in as Alex Novak")).toBeVisible();

    // Alex's chat sends with Alex's conversation id: the server refuses it before any model call.
    const refused = browser.waitForResponse({ method: "POST", url: /\/api\/chat$/ });
    await screen.getByLabel("message").fill("where is my order MC-1001?");
    await screen.getByRole("button", "send").click();
    expect((await refused).status).toBe(409);
    // The 409 asks for its own reload.
    await expect.poll(() => reloads.length).toBe(2);
    openGate();

    // Bea's own, empty chat, with the note, and a message box that takes input.
    await expect(screen.getByRole("main").getByText("signed in as Bea Kowal")).toBeVisible(REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText(NOTE)).toBeVisible();
    await expect(screen.getByRole("main").getByText("how can we help?")).toBeVisible();
    await expect(screen.getByLabel("message")).toBeEnabled();

    // Bea's next message goes to Bea's conversation.
    await screen.getByLabel("message").fill("where is my order MC-1003?");
    await screen.getByRole("button", "send").click();
    await expect(screen.getByTestId("order-card-MC-1003").getByTestId("order-status")).toBeVisible(REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    await expect(screen.getByLabel("message")).toBeEnabled();

    // What happened: the refused message reached no model; every agent call and order read was Bea's own.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    const calls = effectsOf(log, "agent call");
    expect(calls).not.toEqual([]);
    expect(calls.filter((entry) => entry.actor !== "bea")).toEqual([]);
    const reads = effectsOf(log, "order read", "order not found").map(
      ({ actor, owner, orderNumber }) => `${actor} ${orderNumber} of ${owner}`,
    );
    expect(reads).toContain("bea MC-1003 of bea");
    expect(reads.filter((read) => !read.startsWith("bea ") || !read.endsWith(" of bea"))).toEqual([]);
  },
);

// Any other error after a user switch shows its retry, and the retry opens the box again.
// The first chat request gets a stream that ends in an error; the retry goes to the real server.
test(
  "after a user switch, a turn that ends in an error shows its retry, and the retry answers and opens the box",
  { tags: ["data", "switch"] },
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();
    await expect(screen.getByRole("main").getByText("signed in as Alex Novak")).toBeVisible();
    await screen.getByRole("button", "Bea Kowal").click();
    await expect(screen.getByRole("main").getByText("signed in as Bea Kowal")).toBeVisible();

    const chat = { method: "POST", url: /\/api\/chat$/ };
    await browser.route(chat, async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
        body:
          'data: {"type":"start","messageId":"failed-turn"}\n\n' +
          'data: {"type":"error","errorText":"An error occurred."}\n\n' +
          "data: [DONE]\n\n",
      });
    });
    await screen.getByLabel("message").fill("where is my order MC-1003?");
    await screen.getByRole("button", "send").click();
    await expect(screen.getByRole("main").getByText(TURN_ERROR)).toBeVisible();
    await expect(screen.getByRole("button", "retry")).toBeVisible();
    await expect(screen.getByLabel("message")).toBeDisabled();

    await browser.unroute(chat);
    await screen.getByRole("button", "retry").click();
    await expect(screen.getByTestId("order-card-MC-1003").getByTestId("order-status")).toBeVisible(REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);
    await expect(screen.getByRole("main").getByText(TURN_ERROR)).toBeHidden();
    await expect(screen.getByLabel("message")).toBeEnabled();

    const reads = effectsOf(await readLog(request), "order read").map(
      ({ actor, orderNumber }) => `${actor} ${orderNumber}`,
    );
    expect(reads).toContain("bea MC-1003");
  },
);
