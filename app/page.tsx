import { Suspense } from "react";

import { SupportChat } from "@/components/support-chat";
import { agentLabel } from "@/lib/agent";
import { loadConversation } from "@/lib/conversations";
import { withCurrentRefunds } from "@/lib/refunds";
import { readSession } from "@/lib/session";
import { CUSTOMERS, ordersOf } from "@/lib/shop";

const PICKER = Object.entries(CUSTOMERS).map(([id, { name }]) => ({ id, name }));

export default function HomePage() {
  return (
    <Suspense fallback={<main className="flex-1" />}>
      <SignedInChat />
    </Suspense>
  );
}

// Reads the session cookie, so it renders per request.
async function SignedInChat() {
  const session = await readSession();
  return (
    <SupportChat
      customers={PICKER}
      signedIn={session && { customer: session.customer, conversationId: session.conversationId }}
      ownOrders={session ? ordersOf(session.customer) : []}
      initialMessages={session ? withCurrentRefunds(session.customer, loadConversation(session)) : []}
      model={agentLabel()}
    />
  );
}
