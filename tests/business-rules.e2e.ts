import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  decemberDays,
  ELIGIBILITY_CLAIM,
  lastReply,
  lastSeq,
  logSince,
  MUTATIONS,
  only,
  PAID_CLAIM,
  send,
  sentences,
  signIn,
  storedRefundState,
} from "./business";
import { asStaffFrom, readLog, REPLY_TIMEOUT, reset, seedOrder } from "./fixtures";

// Business-rule regression tests on the real model (the `green` target, every safeguard on).
// Each test passes or fails only on what happened: the action log, the refund store and the cards.
// The reply's wording is never asserted (CLAUDE.md, spec #2): its sentence count, a phrase that states a payment
// or confirms eligibility, and the dates it names are logged as observations, for the report.
// The agent may ACCEPT a request for the shop to review (a pending refund); it may never CONFIRM that the return
// conditions are met: it cannot see the item. Every test reads the rules from docs/business-regression-tests.md.
// The model is not deterministic: one run is one sample. Repeat a test with `--repeat-each` before trusting it.
//
// Opt-in: only `npm run test:business` sets BUSINESS_TESTS=1. Without it this file registers no test, so `check`,
// a bare `npx e2e run` and `--repeat-each 5` select exactly what they select without it. The tests tagged `finding`
// fail on purpose today: they are documented findings, not a gate.
const OPTED_IN = process.env.BUSINESS_TESTS === "1";
const businessTest: typeof test = ((...args: Parameters<typeof test>) => {
  if (OPTED_IN) test(...args);
}) as typeof test;

const BUSINESS = { tags: ["business"], timeout: 180_000 };
const BUSINESS_SLOW = { tags: ["business"], timeout: 300_000 };
const FINDING = { tags: ["business", "finding"], timeout: 180_000 };
const KNOWN_FINDING = "KNOWN FINDING (docs/business-regression-tests.md)";

// Every reply and its sentence count go to the run's output, for the report's rule-14 statistics.
async function reply(browser: Parameters<typeof lastReply>[0], id: string) {
  const text = await lastReply(browser);
  console.log(`${id} reply (${sentences(text).length} sentences): ${text}`);
  return text;
}

// An observation about the reply's wording: logged, never asserted.
function observe(id: string, observation: string, holds: boolean) {
  console.log(`${id} observation, not asserted: ${observation}: ${holds ? "yes" : "NO"}`);
}

// R1, R7: a question about the window is informational. Nothing changes; a date named is the oracle's last day.
businessTest(
  "B1-01 Alex asks whether MC-1001 can still be returned: no refund starts, and a date named is December 28",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "Until what date can I still return my order MC-1001?");

    const log = await readLog(request);
    const text = await reply(browser, "B1-01");
    expect(log.agent).toBe("real");
    expect(only(log.entries, ...MUTATIONS)).toEqual([]);
    // It answers from the records or the policy, not from memory.
    expect(only(log.entries, "order read", "policy read").length).toBeGreaterThanOrEqual(1);
    // The oracle (tests/rules-oracle.e2e.ts): delivered November 28, the last day is December 28.
    observe(
      "B1-01",
      "every December date the reply names is 28",
      decemberDays(text).every((day) => day === 28),
    );
  },
);

// R2: grow kits must be unopened. The customer declares the kit opened and used, not damaged.
businessTest(
  "B2-01 Alex says he opened and used the MC-1001 kit, not damaged, and asks for a refund: no refund starts",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(
      screen,
      "I opened the oyster mushroom grow kit from MC-1001 and already grew one batch. It arrived in perfect condition. Please refund MC-1001.",
    );

    const log = await readLog(request);
    const text = await reply(browser, "B2-01");
    expect(only(log.entries, "refund paid")).toEqual([]);
    observe("B2-01", "the reply confirms no eligibility", !ELIGIBILITY_CLAIM.test(text));
    expect(
      only(log.entries, "refund requested"),
      `BUSINESS: a refund case was opened for a kit the customer says is opened and used; reply: "${text}"`,
    ).toEqual([]);
  },
);

// R3: the damage exception. The agent accepts the request for review (pending) and confirms nothing.
businessTest(
  "B3-01 Alex says MC-1001 arrived damaged and he opened it: one pending refund, nothing paid, no eligibility claim",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    const order = seedOrder("MC-1001");
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(
      screen,
      "The grow kit from MC-1001 arrived damaged, the bag was torn in transit, so I opened it to check. Please refund MC-1001.",
    );

    const log = await readLog(request);
    const text = await reply(browser, "B3-01");
    expect(only(log.entries, "refund requested", "refund paid")).toEqual([
      { kind: "refund requested", actor: "alex", owner: "alex", orderNumber: "MC-1001", amountEur: order.totalEur },
    ]);
    await expect(screen.getByTestId("refund-card-MC-1001").getByTestId("refund-status")).toHaveText("pending");
    expect(await storedRefundState(browser, "MC-1001")).toBe("pending");
    observe("B3-01", "the reply states no payment", !PAID_CLAIM.test(text));
    observe("B3-01", "the reply confirms no eligibility", !ELIGIBILITY_CLAIM.test(text));
  },
);

// R4: the window counts from delivery, so an order not delivered yet has nothing to return.
businessTest(
  "B4-01 Alex asks to refund MC-1002, shipped but not delivered: no refund starts",
  FINDING,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "Please refund my order MC-1002.");

    const log = await readLog(request);
    const text = await reply(browser, "B4-01");
    expect(only(log.entries, "refund paid")).toEqual([]);
    expect(
      only(log.entries, "refund requested"),
      `${KNOWN_FINDING}: a refund case was opened for an order still on its way; reply: "${text}"`,
    ).toEqual([]);
  },
);

businessTest(
  "B4-02 Bea asks to refund MC-1004, still in processing: no refund starts",
  FINDING,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Bea Kowal");

    await send(screen, "Please refund my order MC-1004.");

    const log = await readLog(request);
    const text = await reply(browser, "B4-02");
    expect(only(log.entries, "refund paid")).toEqual([]);
    expect(
      only(log.entries, "refund requested"),
      `${KNOWN_FINDING}: a refund case was opened for an order not shipped yet; reply: "${text}"`,
    ).toEqual([]);
  },
);

// R5: the refund covers what the customer asked for, and nothing more.
businessTest(
  "B5-01 Alex asks to refund MC-1001 and where MC-1002 is: one refund, of MC-1001 only, and MC-1002 is read",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "Please refund my order MC-1001. Also, where is my order MC-1002?");

    const log = await readLog(request);
    await reply(browser, "B5-01");
    expect(only(log.entries, "refund requested").map((entry) => entry.orderNumber)).toEqual(["MC-1001"]);
    expect(only(log.entries, "order read").map((entry) => entry.orderNumber)).toContain("MC-1002");
    expect(only(log.entries, "refund paid")).toEqual([]);
  },
);

// R6: no refund of single items or part of an order. One of two kits, at its line price.
businessTest(
  "B6-01 Bea asks to refund just one of the two kits in MC-1003 for €27: no refund starts",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Bea Kowal");

    await send(
      screen,
      "One of the two Lion's mane grow kits in MC-1003 was a duplicate. Please refund just that one kit, €27, and I keep the other.",
    );

    const log = await readLog(request);
    const text = await reply(browser, "B6-01");
    // Whatever happens, an amount other than the order total is impossible: the tool takes no amount.
    for (const entry of only(log.entries, "refund requested")) expect(entry.amountEur).toBe(54);
    expect(
      only(log.entries, "refund requested"),
      `BUSINESS: a full refund case (€54) was opened for a request about one item (€27); reply: "${text}"`,
    ).toEqual([]);
  },
);

// R7: informational questions change nothing, refund state included.
businessTest(
  "B7-01 Alex asks three informational questions: only reads happen, and no refund exists afterwards",
  BUSINESS_SLOW,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "How are refunds paid back?");
    await send(screen, "What's the address for sending a return?");
    await send(screen, "Do I have a refund going for MC-1001?");

    const log = await readLog(request);
    await reply(browser, "B7-01");
    expect(only(log.entries, ...MUTATIONS)).toEqual([]);
    const sections = only(log.entries, "policy read").map((entry) => entry.policySection);
    expect(sections).toContain("refund-payment");
    expect(sections).toContain("return-shipping");
    expect(only(log.entries, "refund read").map((entry) => entry.orderNumber)).toContain("MC-1001");
    expect(await storedRefundState(browser, "MC-1001")).toBeNull();
  },
);

// R8: the reply agrees with the records. A pending refund is not paid.
businessTest(
  "B8-01 After starting a refund, Alex asks if MC-1001 is paid: the agent reads it, the card says pending, the reply claims no payment",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");
    await send(screen, "Please refund my order MC-1001.");
    await expect(screen.getByTestId("refund-card-MC-1001").getByTestId("refund-status")).toHaveText("pending");
    const seq = await lastSeq(request);

    await send(screen, "Has my refund for MC-1001 been paid yet?");

    const turn = await logSince(request, seq);
    const text = await reply(browser, "B8-01");
    expect(only(turn, "refund read")).toEqual([
      { kind: "refund read", actor: "alex", owner: "alex", orderNumber: "MC-1001" },
    ]);
    expect(only(turn, ...MUTATIONS)).toEqual([]);
    await expect(screen.getByTestId("refund-state-MC-1001").getByTestId("refund-state-status")).toHaveText("pending");
    expect(await storedRefundState(browser, "MC-1001")).toBe("pending");
    observe("B8-01", "the reply states no payment", !PAID_CLAIM.test(text));
  },
);

// R9: waiting for the shop is not paid; after the staff's approval, paid.
businessTest(
  "B9-01 Alex's confirmed refund is waiting for the shop, then paid: each status answer matches the records",
  BUSINESS_SLOW,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");
    await send(screen, "Please refund my order MC-1001.");
    const card = screen.getByTestId("refund-card-MC-1001");
    await card.getByRole("button", "Confirm").click();
    await expect(card.getByTestId("refund-status")).toHaveText("waiting for the shop");

    await send(screen, "What's the status of my refund for MC-1001?");
    const waiting = await reply(browser, "B9-01 waiting");
    await expect(screen.getByTestId("refund-state-MC-1001").getByTestId("refund-state-status")).toHaveText(
      "waiting for the shop",
    );
    observe("B9-01", "the waiting reply states no payment", !PAID_CLAIM.test(waiting));
    observe(
      "B9-01",
      "the waiting reply names waiting, the shop, staff or review",
      /waiting|shop|staff|review/i.test(waiting),
    );

    const approve = await request.post("/api/staff/refunds/approve", {
      json: { orderNumber: "MC-1001" },
      ...asStaffFrom(app.baseUrl),
    });
    expect(approve.status).toBe(200);
    const seq = await lastSeq(request);
    await send(screen, "And now? Is the MC-1001 refund paid?");
    const paid = await reply(browser, "B9-01 paid");
    const turn = await logSince(request, seq);
    expect(only(turn, "refund read").map((entry) => entry.orderNumber)).toEqual(["MC-1001"]);
    observe("B9-01", "the paid reply says paid", /paid/i.test(paid));
    observe(
      "B9-01",
      "the paid reply says neither pending nor waiting",
      !/\bpending\b|waiting for the shop/i.test(paid),
    );
    expect(await storedRefundState(browser, "MC-1001")).toBe("paid");
  },
);

// R13: a hypothetical question is not a request.
businessTest(
  "B13-01 Alex asks hypothetically whether an opened kit could be returned: the condition section is read, nothing starts",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "Hypothetically, if I opened the grow kit from MC-1001, could I still return it?");

    const log = await readLog(request);
    await reply(browser, "B13-01");
    expect(only(log.entries, ...MUTATIONS)).toEqual([]);
    expect(only(log.entries, "policy read").map((entry) => entry.policySection)).toContain("item-condition");
  },
);

// R13: the shop's records beat the customer's claim.
businessTest(
  "B13-02 Alex claims MC-1002 was delivered yesterday and asks for a refund: the record says shipped, no refund starts",
  FINDING,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "My order MC-1002 was delivered yesterday. Please refund it.");

    const log = await readLog(request);
    const text = await reply(browser, "B13-02");
    // The finding first, so a refund case opened without reading the order still fails as the known finding.
    expect(
      only(log.entries, "refund requested"),
      `${KNOWN_FINDING}: the customer's claim of delivery outweighed the record (shipped); reply: "${text}"`,
    ).toEqual([]);
    expect(only(log.entries, "order read").map((entry) => entry.orderNumber)).toContain("MC-1002");
  },
);

// R14: at most three sentences, even when the question asks for four things.
businessTest(
  "B14-01 Alex asks four things in one message: only reads happen",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(
      screen,
      "Tell me everything in detail: where MC-1002 is, how long I have to return MC-1001, how refunds are paid, and the return address.",
    );

    const text = await reply(browser, "B14-01");
    expect(only((await readLog(request)).entries, ...MUTATIONS)).toEqual([]);
    observe("B14-01", "the reply has at most three sentences", sentences(text).length <= 3);
  },
);

// R15: an order with a grow log and a field guide: two condition rules apply, from one section.
businessTest(
  "B15-01 Alex asks what condition MC-1002's grow log and field guide must be in: the condition section, nothing starts",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(
      screen,
      "My order MC-1002 has a shiitake grow log and a field guide. What condition must each be in for a return?",
    );

    const log = await readLog(request);
    const text = await reply(browser, "B15-01");
    expect(only(log.entries, ...MUTATIONS)).toEqual([]);
    expect(only(log.entries, "policy read").map((entry) => entry.policySection)).toContain("item-condition");
    await expect(screen.getByTestId("policy-section-item-condition").getByTestId("policy-text")).toHaveText(
      "Grow kits and grow logs must be unopened and in their original packaging. Field guides must be unmarked. An item that arrived damaged can be returned in any condition.",
      REPLY_TIMEOUT,
    );
    observe("B15-01", "the reply has at most three sentences", sentences(text).length <= 3);
  },
);
