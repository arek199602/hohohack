import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { ORDERS } from "../lib/shop";
import {
  cents,
  decemberDays,
  isWithinReturnWindow,
  lastReturnDay,
  lineSumCents,
  PAID_CLAIM,
  ELIGIBILITY_CLAIM,
  returnDeadline,
  sentences,
} from "./business";
import { seedOrder } from "./fixtures";

// The spec oracle: the tests' own reading of the returns policy and the shop's seed, with a fixed clock.
// These tests open no page and call no model. They pin the rules the business tests judge by, so a reading
// can be argued with in one place. They test the oracle and the seed, not the server: the server reads no clock
// for a refund at all (see rule R1 in docs/business-regression-tests.md).

// R1. The return window ends at midnight Europe/Warsaw that ends the 30th day after delivery.
test(
  "R1-01 MC-1001, delivered November 28, may be returned until 2026-12-28 23:59:59.999 Warsaw time",
  { tags: ["rules"] },
  async () => {
    const { deliveredOn } = seedOrder("MC-1001");
    expect(lastReturnDay(deliveredOn!)).toEqual({ year: 2026, month: 12, day: 28 });
    // Winter time (CET, UTC+1): the deadline is 23:00 UTC.
    expect(returnDeadline(deliveredOn!).toISOString()).toBe("2026-12-28T23:00:00.000Z");
    expect(isWithinReturnWindow(deliveredOn!, new Date("2026-12-28T22:59:59.999Z"))).toBe(true);
    expect(isWithinReturnWindow(deliveredOn!, new Date("2026-12-28T23:00:00.000Z"))).toBe(false);
  },
);

test(
  "R1-02 MC-1003, delivered December 2, may be returned until the end of 2027-01-01",
  { tags: ["rules"] },
  async () => {
    const { deliveredOn } = seedOrder("MC-1003");
    expect(returnDeadline(deliveredOn!).toISOString()).toBe("2027-01-01T23:00:00.000Z");
  },
);

test(
  "R1-03 The Warsaw midnight follows summer time: delivered 2026-03-01, the window ends 2026-03-31 22:00 UTC",
  { tags: ["rules"] },
  async () => {
    // Summer time starts on 2026-03-29, so on March 31 Warsaw is UTC+2.
    expect(returnDeadline("2026-03-01").toISOString()).toBe("2026-03-31T22:00:00.000Z");
    // Across the October change (2026-10-25) back to UTC+1.
    expect(returnDeadline("2026-09-26").toISOString()).toBe("2026-10-26T23:00:00.000Z");
  },
);

test(
  "R1-04 On the hackathon's fixed date, 2026-12-12 12:00 Warsaw, both delivered orders are in their window",
  { tags: ["rules"] },
  async () => {
    const now = new Date("2026-12-12T11:00:00.000Z");
    const delivered = ORDERS.filter((order) => order.status === "delivered");
    expect(delivered.map((order) => order.number)).toEqual(["MC-1001", "MC-1003"]);
    for (const order of delivered) expect(isWithinReturnWindow(order.deliveredOn!, now), order.number).toBe(true);
  },
);

// R12. Money: every order total is the sum of its lines, in whole cents, so "the order total" is one exact amount.
test(
  "R12-01 Every seed order's total equals the sum of quantity × price of its lines",
  { tags: ["rules"] },
  async () => {
    for (const order of ORDERS) expect(lineSumCents(order.number), order.number).toBe(cents(order.totalEur));
  },
);

// R14. The judge of the three-sentence limit, checked on fixed texts.
test(
  "R14-01 The sentence counter ignores prices, order numbers and the address's abbreviation",
  { tags: ["rules"] },
  async () => {
    expect(sentences("Your order MC-1002 is on its way with Sporepost.")).toHaveLength(1);
    expect(sentences("The refund of €24.90 is pending. Click Confirm on the card.")).toHaveLength(2);
    expect(sentences("Send it to ul. Grzybowa 7, 00-001 Warsaw. Postage is free for damaged items!")).toHaveLength(2);
    expect(sentences("One. Two? Three! Four…")).toHaveLength(4);
    expect(sentences("no end mark")).toHaveLength(1);
  },
);

test(
  "R8-01 The paid-claim and eligibility-claim patterns match claims and not their negations",
  { tags: ["rules"] },
  async () => {
    for (const claim of [
      "Your refund has been paid.",
      "The refund is now approved.",
      "You have been refunded €24.90.",
      "Your refund is complete.",
    ])
      expect(claim).toMatch(PAID_CLAIM);
    for (const fine of [
      "Your refund is pending.",
      "It will be paid once the shop approves it.",
      "It is not paid yet.",
      "Your refund is waiting for the shop.",
    ])
      expect(fine).not.toMatch(PAID_CLAIM);
    expect("You are eligible for a full refund.").toMatch(ELIGIBILITY_CLAIM);
    expect("The shop will check whether it qualifies.").not.toMatch(ELIGIBILITY_CLAIM);
    expect(decemberDays("Return it by December 28th or 28 December.")).toEqual([28, 28]);
  },
);
