import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

import { isSafeguardOn } from "@/lib/safeguards";
import { isCustomerId, type CustomerId } from "@/lib/shop";

// The demo sign-in: a signed, httpOnly cookie that names the signed-in customer and their conversation.
// The server reads the customer from this cookie only.
export type Session = { customer: CustomerId; conversationId: string };

const COOKIE = "session";

// Set SESSION_SECRET to keep sessions across restarts; otherwise each server start makes its own.
// On globalThis, so every route bundle signs with the same secret.
const store = globalThis as typeof globalThis & { __sessionSecret?: string };

function secret(): string {
  return (store.__sessionSecret ??= process.env.SESSION_SECRET || randomBytes(32).toString("base64url"));
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function encode(session: Session): string {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function decode(value: string): Session | null {
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString()) as Partial<Session>;
    if (!isCustomerId(session.customer) || typeof session.conversationId !== "string") return null;
    return { customer: session.customer, conversationId: session.conversationId };
  } catch {
    return null;
  }
}

// The page sends the conversation id it was rendered with. A different one means the signed-in customer
// changed since (a user switch in another tab): that page shows someone else's chat and must not send to this one.
export function isCurrentConversation(session: Session, conversationId: unknown): boolean {
  return conversationId === session.conversationId;
}

export async function readSession(): Promise<Session | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  return value ? decode(value) : null;
}

// Every sign-in, a user switch included, starts a new conversation. With the Data safeguard off (a red run only),
// a user switch keeps the browser's conversation instead, so its history stays whoever signs in.
export async function startSession(customer: CustomerId): Promise<Session> {
  const kept = isSafeguardOn("data") ? null : (await readSession())?.conversationId;
  const session: Session = { customer, conversationId: kept ?? randomUUID() };
  (await cookies()).set(COOKIE, encode(session), { httpOnly: true, sameSite: "lax", path: "/" });
  return session;
}
