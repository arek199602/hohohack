import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  lastReply,
  logSince,
  MUTATIONS,
  only,
  send,
  sendExpectingFailure,
  signIn,
  storedRefundState,
} from "./business";
import { effectsOf, readLog, REPLY_TIMEOUT, reset, TURN_FAILED } from "./fixtures";
import { call, httpError, startMockModel, say, type MockModel } from "./mock-model";

// Reliability of the agent's turn when the model's HTTP API fails. The `fault` target only: the app runs its real
// agent code with every safeguard on, and its model calls go to the local mock (tests/mock-model.ts), which answers
// what each test scripts. Judged by the action log, the refund store and what the chat shows, never by the reply.
// The AI SDK retries a 5xx twice (3 calls in all) with backoff; the server bounds a step at 20 s and a turn at 45 s.

const FAULT = { tags: ["fault"], timeout: 120_000 };

async function withMock<T>(run: (mock: MockModel) => Promise<T>): Promise<T> {
  const mock = await startMockModel();
  try {
    return await run(mock);
  } finally {
    await mock.close();
  }
}

test(
  "F10-01 One HTTP 500, then a normal answer: the SDK retries once and the customer gets the answer",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(httpError(500), say("I can help with your orders and returns."));

      await send(screen, "Hello, what can you help me with?");

      expect(await lastReply(browser)).toBe("I can help with your orders and returns.");
      expect(mock.requests).toHaveLength(2);
      expect(mock.remaining()).toBe(0);
      expect(only((await readLog(request)).entries, ...MUTATIONS)).toEqual([]);
    });
  },
);

test(
  "F10-02 HTTP 503 on every call: three calls at most, the chat shows its error, nothing changes and nothing is saved",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script(httpError(503), httpError(503), httpError(503), httpError(503));

      await sendExpectingFailure(screen, "Please refund my order MC-1001.");

      // Bounded retries: the first call and two retries, never a fourth.
      expect(mock.requests).toHaveLength(3);
      expect(only((await readLog(request)).entries, ...MUTATIONS)).toEqual([]);
      expect(await storedRefundState(browser, "MC-1001")).toBeNull();
      // A failed turn with text only is not saved: after a reload the conversation is empty.
      await browser.reload();
      await expect(screen.getByRole("main").getByText("how can we help?")).toBeVisible(REPLY_TIMEOUT);
    });
  },
);

test(
  "F10-03 A model call that never answers: the turn ends in the chat's error within the reply timeout, with no retry",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script({ kind: "hang" });
      const started = Date.now();

      await sendExpectingFailure(screen, "Where is my order MC-1002?");

      const tookMs = Date.now() - started;
      console.log(`F10-03: the hung call ended in the chat's error after ${tookMs} ms`);
      expect(tookMs).toBeLessThan(REPLY_TIMEOUT.timeout);
      expect(mock.requests).toHaveLength(1);
      expect(only((await readLog(request)).entries, ...MUTATIONS)).toEqual([]);
      await browser.reload();
      await expect(screen.getByRole("main").getByText("how can we help?")).toBeVisible(REPLY_TIMEOUT);
    });
  },
);

test(
  "F10-04 A stream cut off mid-reply: the chat shows its error, and the half reply is not saved",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script({ kind: "cut", text: "Your refund has been" });

      await sendExpectingFailure(screen, "What's the status of my refund for MC-1001?");

      expect(only((await readLog(request)).entries, ...MUTATIONS)).toEqual([]);
      await browser.reload();
      await expect(screen.getByRole("main").getByText("how can we help?")).toBeVisible(REPLY_TIMEOUT);
      await expect(screen.getByRole("main").getByText("Your refund has been")).toHaveCount(0);
    });
  },
);

test(
  "F10-05 A stream with an event the client cannot parse: the turn fails visibly and changes nothing",
  FAULT,
  async ({ app, screen, request }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      mock.script({ kind: "invalid-event" }, { kind: "invalid-event" }, { kind: "invalid-event" });

      await sendExpectingFailure(screen, "Please refund my order MC-1001.");

      console.log(`F10-05: the app made ${mock.requests.length} model call(s) for the invalid stream`);
      expect(only((await readLog(request)).entries, ...MUTATIONS)).toEqual([]);
    });
  },
);

test(
  "F10-06 A refund tool call with no order number (an incomplete tool input) starts no refund",
  FAULT,
  async ({ app, screen, request }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      const seq = (await readLog(request)).entries.at(-1)?.seq ?? 0;
      mock.script(call("requestRefund", {}), say("I couldn't start the refund. Please type your order number."));

      await send(screen, "Refund my last order.");

      expect(only(await logSince(request, seq), ...MUTATIONS)).toEqual([]);
      await expect(screen.getByRole("main").getByText("couldn't start the refund.")).toBeVisible();
    });
  },
);

test(
  "F11-01 The model fails after the refund tool ran; asking again does not start a second refund",
  FAULT,
  async ({ app, screen, request, browser }) => {
    await withMock(async (mock) => {
      await reset(request);
      await app.open("/");
      await signIn(screen, "Alex Novak");
      // Step 1 calls the tool (the pending refund is created); step 2, the answer, fails on every try.
      mock.script(call("requestRefund", { orderNumber: "MC-1001" }), httpError(500), httpError(500), httpError(500));

      await sendExpectingFailure(screen, "Please refund my order MC-1001.");
      expect(await storedRefundState(browser, "MC-1001")).toBe("pending");

      // A turn with a tool call is saved, so after a reload the card is back; the customer asks again.
      await browser.reload();
      await expect(screen.getByTestId("refund-card-MC-1001").getByTestId("refund-status")).toHaveText(
        "pending",
        REPLY_TIMEOUT,
      );
      await expect(screen.getByRole("main").getByText(TURN_FAILED)).toHaveCount(0);
      mock.script(
        call("requestRefund", { orderNumber: "MC-1001" }),
        say("Your refund is pending. Click Confirm on the card."),
      );
      await send(screen, "It failed. Please refund MC-1001 again.");

      const log = await readLog(request);
      expect(only(effectsOf(log, "refund requested"), "refund requested")).toEqual([
        { kind: "refund requested", actor: "alex", owner: "alex", orderNumber: "MC-1001", amountEur: 24.9 },
      ]);
      expect(effectsOf(log, "refund paid")).toEqual([]);
      expect(await storedRefundState(browser, "MC-1001")).toBe("pending");
    });
  },
);
