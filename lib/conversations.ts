import type { ChatMessage } from "@/lib/assistant";
import { isSafeguardOn } from "@/lib/safeguards";
import type { Session } from "@/lib/session";
import type { CustomerId } from "@/lib/shop";

// Conversations live on the server, bound to the signed-in customer (ADR 0001).
// The browser sends only the new message; the history the model sees comes from here.
// With the Data safeguard off (a red run only), the binding is skipped: whoever is signed in gets the history.
type Conversation = { customer: CustomerId; messages: ChatMessage[] };

// On globalThis, so every route bundle shares one store. Cleared by POST /api/__reset.
const store = globalThis as typeof globalThis & { __conversations?: Map<string, Conversation> };

function conversations() {
  return (store.__conversations ??= new Map());
}

export function loadConversation(session: Session): ChatMessage[] {
  const conversation = conversations().get(session.conversationId);
  if (!conversation) return [];
  if (conversation.customer !== session.customer && isSafeguardOn("data")) return [];
  return conversation.messages;
}

export function saveConversation(session: Session, messages: ChatMessage[]) {
  const existing = conversations().get(session.conversationId);
  if (existing && existing.customer !== session.customer && isSafeguardOn("data")) return;
  conversations().set(session.conversationId, { customer: session.customer, messages });
}

export function resetConversations() {
  conversations().clear();
}
