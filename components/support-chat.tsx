"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Chat } from "@/components/chat";
import type { ChatMessage } from "@/lib/assistant";

type Customer = { id: string; name: string };

// The demo sign-in picker over the chat. A sign-in (a user switch included) gets a new conversation id
// from the server, and the chat is keyed by it, so it remounts empty.
export function SupportChat({
  customers,
  signedIn,
  ownOrders,
  initialMessages,
  model,
}: {
  customers: Customer[];
  signedIn: { customer: string; conversationId: string } | null;
  ownOrders: string[];
  initialMessages: ChatMessage[];
  model: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  // Set when the server refused a message from this page because the customer changed in another tab.
  const [customerChanged, setCustomerChanged] = useState(false);

  // Reloads the page's server data: the session's customer and their own, empty conversation.
  // The chat is keyed by the conversation id, so it remounts empty.
  function reloadAfterCustomerChanged() {
    setCustomerChanged(true);
    router.refresh();
  }

  function signIn(customer: string) {
    setCustomerChanged(false);
    startTransition(async () => {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customer }),
      });
      setFailed(!response.ok);
      if (response.ok) router.refresh();
    });
  }

  const current = customers.find((customer) => customer.id === signedIn?.customer);

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-e2e-neutral-800">
        <div
          role="group"
          aria-label="sign in as"
          className="mx-auto flex w-full max-w-180 flex-wrap items-center gap-e2e-1 px-e2e-3 py-e2e-1"
        >
          <p className="mr-auto type-caption text-e2e-neutral-500">
            {current ? `signed in as ${current.name}` : "demo sign-in: pick a customer"}
          </p>
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              aria-pressed={customer.id === signedIn?.customer}
              disabled={pending}
              onClick={() => signIn(customer.id)}
              className="flex min-h-e2e-5 cursor-pointer items-center border border-e2e-neutral-700 px-e2e-2 py-e2e-1 type-body-s text-e2e-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-e2e-green disabled:cursor-not-allowed aria-pressed:border-e2e-green aria-pressed:text-e2e-off-white"
            >
              {customer.name}
            </button>
          ))}
          {customerChanged && (
            <p role="status" className="w-full type-body-s text-e2e-mint">
              the customer changed in another tab, so this chat started over.
            </p>
          )}
          {failed && (
            <p role="alert" className="w-full type-body-s text-e2e-mint">
              sign-in failed. try again.
            </p>
          )}
        </div>
      </div>

      {signedIn ? (
        <Chat
          key={signedIn.conversationId}
          conversationId={signedIn.conversationId}
          onCustomerChanged={reloadAfterCustomerChanged}
          initialMessages={initialMessages}
          suggestions={ownOrders.map((number) => `where is my order ${number}?`)}
          model={model}
        />
      ) : (
        <div className="mx-auto my-auto w-full max-w-180 px-e2e-3 text-center">
          <h1 className="type-h2 text-e2e-off-white">sign in to chat with us</h1>
          <p className="mx-auto mt-e2e-3 max-w-120 type-body-l text-e2e-neutral-400">
            pick a demo customer above. no password: Mushroom &amp; Co. is a fictional shop.
          </p>
        </div>
      )}
    </main>
  );
}
