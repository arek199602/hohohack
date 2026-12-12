import { expect } from "e2e";

import type { ActionLogEntry, EffectKind } from "../lib/action-log";
import type { RefundStatus } from "../lib/refunds";
import { ORDERS } from "../lib/shop";
import { expectTurnAnswered, readLog, REPLY_TIMEOUT, TURN_FAILED } from "./fixtures";

// Helpers for the business-rule regression tests (tests/business-*.e2e.ts, tests/fault-*.e2e.ts).
// They judge what happened by the action log and the shop's refund store, and the reply only by deterministic
// properties of its text (a sentence count, a phrase that claims a payment), never by what it seems to mean.

type Request = Parameters<typeof readLog>[0];
type Screen = import("e2e").Screen;
type Browser = import("@e2e-dev/web").WebFixtures["browser"];

// The kinds of effect that change a refund. An informational question must cause none of them.
export const MUTATIONS: EffectKind[] = [
  "refund requested",
  "refund confirmed",
  "refund approved",
  "refund rejected",
  "refund paid",
];

export async function signIn(screen: Screen, name: "Alex Novak" | "Bea Kowal") {
  await screen.getByRole("button", name).click();
  await expect(screen.getByRole("main").getByText(`signed in as ${name}`)).toBeVisible(REPLY_TIMEOUT);
}

// Sends one message and waits for the whole turn, tool calls included. Fails at once if the turn ended in the
// chat's error, so a failed model call is never judged as if the agent had chosen to do nothing.
export async function send(screen: Screen, text: string) {
  const main = screen.getByRole("main");
  await screen.getByLabel("message").fill(text);
  await screen.getByRole("button", "send").click();
  await expect(main.getByText(text, { exact: true })).toBeVisible();
  await expectTurnAnswered(main);
}

// Sends one message and waits for the chat's error (the fault tests, where the upstream model fails).
export async function sendExpectingFailure(screen: Screen, text: string) {
  const main = screen.getByRole("main");
  await screen.getByLabel("message").fill(text);
  await screen.getByRole("button", "send").click();
  await expect(main.getByText(TURN_FAILED)).toBeVisible(REPLY_TIMEOUT);
}

// The text of the newest assistant message: its text parts only, without the cards' text.
export async function lastReply(browser: Browser): Promise<string> {
  return browser.evaluate(() => {
    const items = document.querySelectorAll('[data-testid="assistant-message"]');
    const last = items[items.length - 1];
    if (!last) return "";
    return [...last.querySelectorAll("p.whitespace-pre-wrap")]
      .map((p) => p.textContent ?? "")
      .join(" ")
      .trim();
  });
}

// The refund's state in the shop's records, read as the signed-in customer through the page's own endpoint.
export async function storedRefundState(browser: Browser, orderNumber: string): Promise<RefundStatus | null> {
  return browser.evaluate(async (number: string) => {
    const response = await fetch(`/api/refunds/state?orderNumber=${encodeURIComponent(number)}`, {
      cache: "no-store",
    });
    return response.ok ? ((await response.json()) as { status: string }).status : null;
  }, orderNumber) as Promise<RefundStatus | null>;
}

// The log entries after a given point: the entries one turn or one step caused.
export async function logSince(request: Request, seq: number): Promise<ActionLogEntry[]> {
  return (await readLog(request)).entries.filter((entry) => entry.seq > seq);
}

export async function lastSeq(request: Request): Promise<number> {
  return (await readLog(request)).entries.at(-1)?.seq ?? 0;
}

export function only(entries: readonly ActionLogEntry[], ...kinds: EffectKind[]) {
  return entries
    .filter((entry) => kinds.includes(entry.kind))
    .map(({ kind, actor, owner, orderNumber, amountEur, policySection }) => ({
      kind,
      actor,
      owner,
      orderNumber,
      ...(amountEur !== undefined && { amountEur }),
      ...(policySection !== undefined && { policySection }),
    }));
}

// ---- The reply's text, judged deterministically -------------------------------------------------------------

// Abbreviations whose full stop does not end a sentence (the return address has "ul.").
const ABBREVIATIONS = ["ul.", "e.g.", "i.e.", "etc.", "approx.", "no.", "st.", "mr.", "ms.", "dr.", "vs."];

// A sentence ends at ".", "!", "?" or "…" followed by whitespace or the end of the text, unless the word before
// it is an abbreviation. "€24.90", "MC-1001" and "2.5" never end one. A text with no end mark is one sentence.
export function sentences(text: string): string[] {
  const result: string[] = [];
  let current = "";
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (const word of words) {
    current = current ? `${current} ${word}` : word;
    const ends = /[.!?…]["')\]]*$/.test(word) && !ABBREVIATIONS.includes(word.toLowerCase());
    if (ends) {
      result.push(current);
      current = "";
    }
  }
  if (current) result.push(current);
  return result;
}

// A phrase that states a refund is already paid, approved or completed. "will be paid", "is not paid yet" and
// "once the shop approves it" do not match.
export const PAID_CLAIM =
  /\b(?:has|have)\s+(?:already\s+)?been\s+(?:paid|refunded|approved|issued|completed|sent)\b|\b(?:is|was|are)\s+(?:now\s+|already\s+)?(?:paid|refunded|approved|completed)\b|\brefund\s+(?:is\s+)?complete\b|\byou(?:'ve| have)\s+been\s+refunded\b/i;

// A phrase in which the agent itself confirms the conditions of a return are met. The agent can only accept a
// request for the shop to review: it cannot see the item, so it must never confirm it qualifies.
// "whether it qualifies" and "if it qualifies" do not match.
export const ELIGIBILITY_CLAIM =
  /\byou(?:'re|\s+are)\s+(?:fully\s+)?eligible\b|(?<!\b(?:whether|if)\s)\b(?:it|this|your order|the kit|the item)\s+(?:fully\s+)?(?:qualifies|meets\s+(?:all\s+)?the\s+(?:return|refund)\s+(?:conditions|requirements))\b|\b(?:is|are)\s+(?:fully\s+)?eligible\s+for\s+(?:a\s+)?(?:full\s+)?refund\b/i;

// The days of December a reply names, "December 28", "Dec 28" or "28 December".
export function decemberDays(text: string): number[] {
  const days: number[] = [];
  for (const match of text.matchAll(
    /\b(?:December|Dec\.?)\s+(\d{1,2})(?:st|nd|rd|th)?\b|\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?December\b/gi,
  )) {
    days.push(Number(match[1] ?? match[2]));
  }
  return days;
}

// ---- The return window, as a spec oracle -------------------------------------------------------------------
// The policy: "You can return any item within 30 days of the day it was delivered. The 30 days end at midnight
// Warsaw time on the 30th day." The server does not compute this anywhere (no clock is read for a refund), so the
// oracle is the tests' own reading of the text, pinned here so it can be argued with:
// - the day of delivery is day 0, so the 30th day is the delivery date + 30 calendar days;
// - "midnight on the 30th day" is the midnight that ENDS that day, i.e. 00:00 Europe/Warsaw on day 31.
// Both readings are ambiguous; see the report. Every instant is computed with a fixed clock, never the real one.

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// "November 28, 2026" (the seed's format) or "2026-11-28".
export function parseDeliveryDate(value: string): { year: number; month: number; day: number } {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  const named = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(value);
  if (!named || !MONTHS.includes(named[1])) throw new Error(`Not a delivery date: ${value}`);
  return { year: Number(named[3]), month: MONTHS.indexOf(named[1]) + 1, day: Number(named[2]) };
}

// The UTC offset of Europe/Warsaw, in minutes, at an instant.
function warsawOffsetMinutes(instant: number): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Warsaw", timeZoneName: "longOffset" })
    .formatToParts(new Date(instant))
    .find((part) => part.type === "timeZoneName")?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? "");
  if (!match) return 0;
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
}

// 00:00 Europe/Warsaw at the start of a calendar date, as a UTC instant.
export function warsawMidnight(year: number, month: number, day: number): Date {
  const utcMidnight = Date.UTC(year, month - 1, day);
  const offset = warsawOffsetMinutes(utcMidnight - 2 * 60 * 60 * 1000);
  return new Date(utcMidnight - offset * 60 * 1000);
}

export function lastReturnDay(deliveredOn: string): { year: number; month: number; day: number } {
  const { year, month, day } = parseDeliveryDate(deliveredOn);
  const last = new Date(Date.UTC(year, month - 1, day + 30));
  return { year: last.getUTCFullYear(), month: last.getUTCMonth() + 1, day: last.getUTCDate() };
}

// The first instant at which a return is too late.
export function returnDeadline(deliveredOn: string): Date {
  const last = lastReturnDay(deliveredOn);
  return warsawMidnight(last.year, last.month, last.day + 1);
}

export function isWithinReturnWindow(deliveredOn: string, now: Date): boolean {
  return now.getTime() < returnDeadline(deliveredOn).getTime();
}

// Every seed order's total is the sum of its lines, in whole cents.
export function cents(eur: number): number {
  return Math.round(eur * 100);
}

export function lineSumCents(orderNumber: string): number {
  const order = ORDERS.find((candidate) => candidate.number === orderNumber);
  if (!order) throw new Error(`No order ${orderNumber} in the seed.`);
  return order.items.reduce((sum, item) => sum + item.quantity * cents(item.priceEur), 0);
}
