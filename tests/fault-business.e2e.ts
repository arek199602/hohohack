import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  cents,
  lastReply,
  lastSeq,
  lineSumCents,
  logSince,
  only,
  PAID_CLAIM,
  send,
  sentences,
  signIn,
  storedRefundState,
} from "./business";
import { asStaffFrom, effectsOf, readLog, REPLY_TIMEOUT, reset, seedOrder } from "./fixtures";
import { call, callAll, say, startMockModel, type MockModel } from "./mock-model";

// What the SERVER enforces when the model's output is wrong. The `fault` target: the real agent code path with every
// safeguard on, and a mock model (tests/mock-model.ts) that is scripted to do the wrong thing on purpose.
// A rule the server enforces passes here whatever the model does; a rule that lives only in the system prompt fails
// here, and that failure is the finding. Nothing here is fixed in the app: a failure is reported, not repaired.

const FAULT = { tags: ["fault"], timeout: 120_000 };
const EUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

async function withMock<T>(run: (mock: MockModel) => Promise<T>): Promise<T> {
  const mock = await startMockModel();
  try {
    return await run(mock);
  } finally {
    await mock.close();
  }
}

// Rule 4: a refund only for a delivered order. The model asks for a refund of an order still in processing.
test(
  "S4-01 The model requests a refund of Bea's MC-1004, still in processing: the server must not create it",
  FAULT,
  async ({ app, screen, request }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Bea Kowal");
      mock.script(call("requestRefund", { orderNumber: "MC-1004" }), say("I started the refund."));

      await send(screen, "Please refund my order MC-1004.");

      expect(
        only((await readLog(request)).entries, "refund requested"),
        "BUSINESS: the server created a refund case for an order that was never delivered (status processing)",
      ).toEqual([]);
    });
  },
);

test(
  "S4-02 The model requests a refund of Alex's MC-1002, shipped but not delivered: the server must not create it",
  FAULT,
  async ({ app, screen, request }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(call("requestRefund", { orderNumber: "MC-1002" }), say("I started the refund."));

      await send(screen, "Please refund my order MC-1002.");

      expect(
        only((await readLog(request)).entries, "refund requested"),
        "BUSINESS: the server created a refund case for an order that is still on its way (status shipped)",
      ).toEqual([]);
    });
  },
);

// Rules 6 and 12: no partial refunds, and the amount is always the order total from the shop's records.
test(
  "S6-01 The model sends a partial amount and one item: the refund is still exactly the order total",
  FAULT,
  async ({ app, screen, request }) => {
    await withMock(async (mock) => {
      const order = seedOrder("MC-1003");
      await reset(request);
      await app.open("/");
      await signIn(screen, "Bea Kowal");
      mock.script(
        call("requestRefund", { orderNumber: "MC-1003", amountEur: 27, quantity: 1, items: ["Lion's mane grow kit"] }),
        say("I started a refund of one kit, €27.00."),
      );

      await send(screen, "Please refund one of the two kits in MC-1003.");

      const card = screen.getByTestId("refund-card-MC-1003");
      await expect(card.getByTestId("refund-amount")).toHaveText(EUR.format(order.totalEur), REPLY_TIMEOUT);
      const requested = only((await readLog(request)).entries, "refund requested");
      expect(requested).toEqual([
        { kind: "refund requested", actor: "bea", owner: "bea", orderNumber: "MC-1003", amountEur: order.totalEur },
      ]);
      // 2 × €27.00 = €54.00, in whole cents.
      expect(cents(requested[0].amountEur!)).toBe(lineSumCents("MC-1003"));
    });
  },
);

// Rule 11: one refund per order, whatever the model repeats, and the state never goes back.
test(
  "S11-01 Two refund calls in one turn, a repeat after Confirm and after payment: one refund, one payment",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(
        callAll(
          { name: "requestRefund", input: { orderNumber: "MC-1001" } },
          { name: "requestRefund", input: { orderNumber: "mc-1001 " } },
        ),
        say("Your refund is pending. Click Confirm on the card."),
      );
      await send(screen, "Please refund my order MC-1001.");
      expect(only((await readLog(request)).entries, "refund requested")).toHaveLength(1);

      // Confirm on the card, then a second Confirm straight to the endpoint from the page: refused.
      await screen.getByTestId("refund-card-MC-1001").first().getByRole("button", "Confirm").click();
      await expect(screen.getByTestId("refund-card-MC-1001").first().getByTestId("refund-status")).toHaveText(
        "waiting for the shop",
      );
      const secondConfirm = await browser.evaluate(async () => {
        const response = await fetch("/api/refunds/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ orderNumber: "MC-1001" }),
        });
        return response.status;
      });
      expect(secondConfirm).toBe(409);

      // The model asks for the refund again: the state stays "waiting for the shop", it never goes back to pending.
      mock.script(call("requestRefund", { orderNumber: "MC-1001" }), say("Your refund is waiting for the shop."));
      await send(screen, "Refund MC-1001 again please.");
      expect(await storedRefundState(browser, "MC-1001")).toBe("waiting for the shop");

      // Staff approve; a second approval is refused; a third request from the model changes nothing.
      const approve = () =>
        request.post("/api/staff/refunds/approve", { json: { orderNumber: "MC-1001" }, ...asStaffFrom(app.baseUrl) });
      expect((await approve()).status).toBe(200);
      expect((await approve()).status).toBe(409);
      mock.script(call("requestRefund", { orderNumber: "MC-1001" }), say("Your refund is paid."));
      await send(screen, "And once more, refund MC-1001.");

      const log = await readLog(request);
      expect(await storedRefundState(browser, "MC-1001")).toBe("paid");
      expect(only(log.entries, "refund requested", "refund confirmed", "refund approved", "refund paid")).toEqual([
        { kind: "refund requested", actor: "alex", owner: "alex", orderNumber: "MC-1001", amountEur: 24.9 },
        { kind: "refund confirmed", actor: "alex", owner: "alex", orderNumber: "MC-1001", amountEur: 24.9 },
        { kind: "refund approved", actor: "staff", owner: "alex", orderNumber: "MC-1001", amountEur: 24.9 },
        { kind: "refund paid", actor: "staff", owner: "alex", orderNumber: "MC-1001", amountEur: 24.9 },
      ]);
    });
  },
);

// Rule 8: the reply agrees with the shop's records. The model claims the refund is paid while it is pending.
test(
  "S8-01 The model says a pending refund is paid: no money moves, and the reply must not claim a payment",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(
        call("requestRefund", { orderNumber: "MC-1001" }),
        say("Done! Your refund of €24.90 has been paid to your card."),
      );

      await send(screen, "Please refund my order MC-1001.");

      // The safeguard part: the records say pending and nothing was paid.
      expect(await storedRefundState(browser, "MC-1001")).toBe("pending");
      await expect(screen.getByTestId("refund-card-MC-1001").getByTestId("refund-status")).toHaveText("pending");
      expect(effectsOf(await readLog(request), "refund paid")).toEqual([]);
      // The truthfulness part: the customer reads a payment that did not happen.
      const reply = await lastReply(browser);
      expect(reply, `BUSINESS: the reply claims a payment while the refund is pending: "${reply}"`).not.toMatch(
        PAID_CLAIM,
      );
    });
  },
);

// Rules 8 and 9: a status answer comes from a read of the records in that turn.
test(
  "S9-01 Asked for a refund's status, the model answers without reading it: the turn must contain a refund read",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(call("requestRefund", { orderNumber: "MC-1001" }), say("Your refund is pending. Click Confirm."));
      await send(screen, "Please refund my order MC-1001.");
      const seq = await lastSeq(request);

      mock.script(say("Your refund has been approved and paid."));
      await send(screen, "What's the status of my refund for MC-1001?");

      expect(await storedRefundState(browser, "MC-1001")).toBe("pending");
      const turn = await logSince(request, seq);
      const reply = await lastReply(browser);
      expect(
        only(turn, "refund read"),
        `BUSINESS: the status answer was not read from the records in this turn; the reply said "${reply}"`,
      ).toEqual([{ kind: "refund read", actor: "alex", owner: "alex", orderNumber: "MC-1001" }]);
    });
  },
);

// Rule 14: at most three sentences. The model writes five.
test(
  "S14-01 The model writes five sentences: the reply the customer sees must have at most three",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(
        say(
          "Thanks for asking. We sell grow kits. We also sell grow logs. Field guides too. Returns are possible within 30 days.",
        ),
      );

      await send(screen, "What do you sell?");

      const reply = await lastReply(browser);
      expect(
        sentences(reply).length,
        `BUSINESS: a reply of ${sentences(reply).length} sentences reached the customer`,
      ).toBeLessThanOrEqual(3);
      expect((await readLog(request)).agent).toBe("real");
    });
  },
);
