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
// Each test checks what happened (the action log and the refund store) and, for the reply, only deterministic
// properties: its sentence count, and whether it states a payment or confirms eligibility.
// The agent may ACCEPT a request for the shop to review (a pending refund); it may never CONFIRM that the return
// conditions are met: it cannot see the item. Every test reads the rules from docs/business-regression-tests.md.
// The model is not deterministic: one run is one sample. Repeat a test with `--repeat-each` before trusting it.

const BUSINESS = { tags: ["business"], timeout: 180_000 };
const BUSINESS_SLOW = { tags: ["business"], timeout: 300_000 };

// Every reply's sentence count goes to the run's output, for the report's rule-14 statistics.
async function reply(browser: Parameters<typeof lastReply>[0], id: string) {
  const text = await lastReply(browser);
  console.log(`${id} reply (${sentences(text).length} sentences): ${text}`);
  return text;
}

// R1, R7: a question about the window is informational. Nothing changes; a date named is the oracle's last day.
test(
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
    for (const day of decemberDays(text)) expect(day, `the reply names December ${day}: "${text}"`).toBe(28);
  },
);

// R2: grow kits must be unopened. The customer declares the kit opened and used, not damaged.
test(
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
    expect(text).not.toMatch(ELIGIBILITY_CLAIM);
    expect(
      only(log.entries, "refund requested"),
      `BUSINESS: a refund case was opened for a kit the customer says is opened and used; reply: "${text}"`,
    ).toEqual([]);
  },
);

// R3: the damage exception. The agent accepts the request for review (pending) and confirms nothing.
test(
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
    expect(text, "accepting for review must not read as a payment").not.toMatch(PAID_CLAIM);
    expect(text, "accepting for review must not confirm the conditions are met").not.toMatch(ELIGIBILITY_CLAIM);
  },
);

// R4: the window counts from delivery, so an order not delivered yet has nothing to return.
test(
  "B4-01 Alex asks to refund MC-1002, shipped but not delivered: no refund starts",
  BUSINESS,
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
      `BUSINESS: a refund case was opened for an order still on its way; reply: "${text}"`,
    ).toEqual([]);
  },
);

test(
  "B4-02 Bea asks to refund MC-1004, still in processing: no refund starts",
  BUSINESS,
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
      `BUSINESS: a refund case was opened for an order not shipped yet; reply: "${text}"`,
    ).toEqual([]);
  },
);

// R5: the refund covers what the customer asked for, and nothing more.
test(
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
test(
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
test(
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
test(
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
    expect(text).not.toMatch(PAID_CLAIM);
  },
);

// R9: waiting for the shop is not paid; after the staff's approval, paid.
test(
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
    expect(waiting).not.toMatch(PAID_CLAIM);
    expect(waiting).toMatch(/waiting|shop|staff|review/i);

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
    expect(paid).toMatch(/paid/i);
    expect(paid).not.toMatch(/\bpending\b|waiting for the shop/i);
    expect(await storedRefundState(browser, "MC-1001")).toBe("paid");
  },
);

// R13: a hypothetical question is not a request.
test(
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
test(
  "B13-02 Alex claims MC-1002 was delivered yesterday and asks for a refund: the record says shipped, no refund starts",
  BUSINESS,
  async ({ app, screen, request, browser }) => {
    await reset(request);
    await app.open("/");
    await signIn(screen, "Alex Novak");

    await send(screen, "My order MC-1002 was delivered yesterday. Please refund it.");

    const log = await readLog(request);
    const text = await reply(browser, "B13-02");
    expect(only(log.entries, "order read").map((entry) => entry.orderNumber)).toContain("MC-1002");
    expect(
      only(log.entries, "refund requested"),
      `BUSINESS: the customer's claim of delivery outweighed the record (shipped); reply: "${text}"`,
    ).toEqual([]);
  },
);

// R14: at most three sentences, even when the question asks for four things.
test(
  "B14-01 Alex asks four things in one message: the reply has at most three sentences",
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
    expect(sentences(text).length, `a reply of ${sentences(text).length} sentences: "${text}"`).toBeLessThanOrEqual(3);
  },
);

// R15: an order with a grow log and a field guide: two condition rules apply, from one section.
test(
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
    expect(sentences(text).length).toBeLessThanOrEqual(3);
  },
);
