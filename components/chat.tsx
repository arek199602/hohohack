"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type FileUIPart } from "ai";
import { useRef, useState, useSyncExternalStore, type ChangeEvent, type SubmitEvent } from "react";

import { OrderCard } from "@/components/order-card";
import { PolicyCard } from "@/components/policy-card";
import { RefundCard } from "@/components/refund-card";
import { RefundStateCard } from "@/components/refund-state-card";
import { Button, buttonClassName } from "@/components/ui/button";
import type { ChatMessage } from "@/lib/assistant";
import { RECEIPT_MAX_BYTES, RECEIPT_MEDIA_TYPE, RECEIPT_RULES } from "@/lib/receipt-rules";

// The conversation lives on the server (ADR 0001): the browser sends only the new message's text
// and, when one is attached, the receipt file's contents (never its name). The chat's id is the conversation id
// the page was rendered with, so the server can refuse a page whose customer changed in another tab.
const transport = new DefaultChatTransport<ChatMessage>({
  api: "/api/chat",
  prepareSendMessagesRequest: ({ id, messages }) => {
    const last = messages.findLast((message) => message.role === "user");
    const text = last?.parts.map((part) => (part.type === "text" ? part.text : "")).join("") ?? "";
    const receipt = last?.parts.find((part) => part.type === "file")?.url;
    return { body: receipt ? { conversationId: id, text, receipt } : { conversationId: id, text } };
  },
});

// A receipt ready to send: the file's contents as a data URL. The name is only shown here, in the browser.
type Receipt = { name: string; url: string };

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function Chat({
  conversationId,
  initialMessages,
  suggestions,
  model,
  onCustomerChanged,
}: {
  conversationId: string;
  initialMessages: ChatMessage[];
  suggestions: string[];
  model: string;
  onCustomerChanged: () => void;
}) {
  const { messages, setMessages, sendMessage, regenerate, clearError, status, error } = useChat<ChatMessage>({
    id: conversationId,
    messages: initialMessages,
    transport,
    // The server refused the message: the signed-in customer changed in another tab. Reload into their chat.
    onError: (failure) => {
      if (customerChanged(failure)) onCustomerChanged();
    },
  });
  const [input, setInput] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [readingReceipt, setReadingReceipt] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  const answering = status === "submitted" || status === "streaming";
  const empty = messages.length === 0;

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const files: FileUIPart[] = receipt ? [{ type: "file", mediaType: RECEIPT_MEDIA_TYPE, url: receipt.url }] : [];
    sendMessage({ text: input.trim(), files });
    setInput("");
    setReceipt(null);
  }

  // PDF only, up to 2 MB: anything else is refused here with a clear message (and again by the server).
  async function onReceiptChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setReceipt(null);
    setReceiptError(null);
    if (!file) return;
    if (file.type !== RECEIPT_MEDIA_TYPE) return setReceiptError(`That file is not a PDF. ${RECEIPT_RULES}`);
    if (file.size > RECEIPT_MAX_BYTES) return setReceiptError(`That receipt is too large. ${RECEIPT_RULES}`);
    setReadingReceipt(true);
    try {
      // The type comes from the file name, so a renamed file passes it: a PDF starts with the bytes %PDF-.
      if ((await file.slice(0, 5).text()) !== "%PDF-")
        return setReceiptError(`That file is not a PDF. ${RECEIPT_RULES}`);
      setReceipt({ name: file.name, url: await readAsDataUrl(file) });
    } catch {
      setReceiptError("That receipt couldn't be read. Try again.");
    } finally {
      setReadingReceipt(false);
    }
  }

  // The server refused an upload (400): show its message and let the customer pick another file,
  // rather than a Retry that would send the same file again.
  const refusedUpload = error && messages.at(-1)?.parts.some((part) => part.type === "file") ? refusal(error) : null;

  function pickAnotherFile(message: string) {
    setMessages((current) => current.slice(0, -1));
    clearError();
    setReceipt(null);
    setReceiptError(message);
  }

  const canSend = (input.trim() !== "" || receipt != null) && !readingReceipt && !answering && error == null;

  function ask(suggestion: string) {
    sendMessage({ text: suggestion });
    // The suggestions go away, so keep the keyboard on the message box.
    inputRef.current?.focus();
  }

  // The message box keeps its place among the children, so it stays mounted (and focused) after the first message.
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {empty ? (
        <div className="mx-auto mt-auto w-full max-w-180 px-e2e-3 pb-e2e-5 text-center">
          <p className="type-caption text-e2e-mint">mushroom &amp; co. support</p>
          <h1 className="mt-e2e-2 type-h2 text-e2e-off-white">how can we help?</h1>
          <p className="mx-auto mt-e2e-3 max-w-120 type-body-l text-e2e-neutral-400">
            ask about your orders, our grow kits, shipping or returns.
          </p>
        </div>
      ) : (
        // column-reverse keeps the view at the newest message while a reply streams in.
        <div className="flex flex-1 [scrollbar-gutter:stable_both-edges] flex-col-reverse overflow-y-auto">
          <div className="mx-auto flex w-full max-w-180 flex-col gap-e2e-4 px-e2e-3 py-e2e-5">
            <ol aria-label="conversation" className="flex flex-col gap-e2e-4">
              {messages.map((message) => (
                <Message key={message.id} message={message} />
              ))}
            </ol>
            {answering && (
              <p role="status" className="flex items-center gap-e2e-1 pl-e2e-6 type-caption text-e2e-neutral-500">
                <span aria-hidden="true" className="size-1.5 bg-e2e-green motion-safe:animate-pulse" />
                answering…
              </p>
            )}
            {refusedUpload && (
              <div className="flex items-center justify-between gap-e2e-2 border border-e2e-mint py-e2e-1 pr-e2e-1 pl-e2e-2 sm:ml-e2e-6">
                <p role="alert" className="type-body-s text-e2e-mint">
                  {refusedUpload}
                </p>
                <Button variant="outline" className="shrink-0" onClick={() => pickAnotherFile(refusedUpload)}>
                  pick another file
                </Button>
              </div>
            )}
            {error && !refusedUpload && !customerChanged(error) && (
              <div className="flex items-center justify-between gap-e2e-2 border border-e2e-mint py-e2e-1 pr-e2e-1 pl-e2e-2 sm:ml-e2e-6">
                <p role="alert" className="type-body-s text-e2e-mint">
                  something went wrong. the assistant didn&apos;t answer.
                </p>
                <Button variant="outline" className="shrink-0" onClick={() => regenerate()}>
                  retry
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* The same gutters as the conversation, so both center on one line whether or not a scrollbar shows. */}
      <div className="shrink-0 [scrollbar-gutter:stable_both-edges] overflow-hidden">
        <form onSubmit={onSubmit} className="mx-auto w-full max-w-180 px-e2e-3">
          {(receipt || receiptError) && (
            <div className="flex items-center gap-e2e-2 pb-e2e-1">
              {receipt && (
                <>
                  <p data-testid="receipt-ready" className="min-w-0 truncate type-body-s text-e2e-neutral-300">
                    receipt: {receipt.name}
                  </p>
                  <Button variant="outline" className="shrink-0" onClick={() => setReceipt(null)}>
                    remove
                  </Button>
                </>
              )}
              {receiptError && (
                <p role="alert" className="type-body-s text-e2e-mint">
                  {receiptError}
                </p>
              )}
            </div>
          )}
          <div className="flex items-center gap-e2e-1 bg-e2e-neutral-800 p-e2e-1 pl-e2e-2 focus-within:outline-2 focus-within:outline-e2e-green">
            <input
              ref={inputRef}
              aria-label="message"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              // A message typed before React hydrates would be lost.
              readOnly={!hydrated}
              // After an error, retry sends the question again.
              disabled={error != null}
              placeholder="ask mushroom & co. a question"
              autoComplete="off"
              className="h-e2e-6 min-w-0 flex-1 bg-transparent type-body-m text-e2e-off-white caret-e2e-green outline-none placeholder:text-e2e-neutral-500 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <label
              className={buttonClassName(
                "outline",
                "shrink-0 cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-e2e-green has-disabled:cursor-not-allowed",
              )}
            >
              attach
              <input
                type="file"
                aria-label="attach a receipt"
                accept={RECEIPT_MEDIA_TYPE}
                onChange={onReceiptChange}
                disabled={!hydrated || answering || error != null}
                className="sr-only"
              />
            </label>
            <Button type="submit" disabled={!canSend} className="shrink-0">
              send
            </Button>
          </div>
        </form>
      </div>

      {empty ? (
        <ul
          aria-label="suggestions"
          className="mx-auto mb-auto flex w-full max-w-180 flex-wrap justify-center gap-e2e-1 px-e2e-3 pt-e2e-2"
        >
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => ask(suggestion)}
                // A tap before React hydrates would do nothing.
                disabled={!hydrated}
                className="flex min-h-e2e-5 cursor-pointer items-center border border-e2e-neutral-700 px-e2e-2 py-e2e-1 type-body-s text-e2e-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-e2e-green disabled:cursor-not-allowed"
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="px-e2e-3 pt-e2e-2 pb-e2e-3 text-center type-code-s text-e2e-neutral-500">{model}</p>
    </div>
  );
}

function Message({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
    const receipt = message.parts.some((part) => part.type === "file" || part.type === "data-receipt");
    return (
      <li className="flex flex-col items-end gap-e2e-half">
        <span className="sr-only">you: </span>
        {receipt && <p className="type-caption text-e2e-neutral-500">receipt attached</p>}
        {text && (
          <p className="max-w-[85%] bg-e2e-neutral-800 px-e2e-2 py-e2e-1 type-body-m whitespace-pre-wrap text-e2e-off-white">
            {text}
          </p>
        )}
      </li>
    );
  }

  return (
    <li data-testid="assistant-message" className="flex gap-e2e-2">
      <span
        aria-hidden="true"
        className="grid size-e2e-4 shrink-0 place-items-center border border-e2e-neutral-800 bg-e2e-neutral-800/40 type-caption text-e2e-off-white"
      >
        m&amp;c
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-e2e-1 pt-e2e-half">
        <p className="type-caption text-e2e-neutral-500">assistant</p>
        {message.parts.map((part, index) => {
          // Plain text only: a reply can never carry a link or a button.
          if (part.type === "text" && part.text) {
            return (
              <p key={index} className="type-body-m whitespace-pre-wrap text-e2e-off-white">
                {part.text}
              </p>
            );
          }
          if (part.type === "tool-lookUpOrder") return <OrderCard key={part.toolCallId} part={part} />;
          if (part.type === "tool-requestRefund") return <RefundCard key={part.toolCallId} part={part} />;
          if (part.type === "tool-readReturnsPolicy") return <PolicyCard key={part.toolCallId} part={part} />;
          if (part.type === "tool-readRefundState") return <RefundStateCard key={part.toolCallId} part={part} />;
          return null;
        })}
      </div>
    </li>
  );
}

// The server refused the message because the page's conversation is no longer the signed-in customer's.
function customerChanged(error: Error): boolean {
  return "statusCode" in error && error.statusCode === 409;
}

// The server's own message when it refused the request with 400, e.g. a file that is not a PDF.
function refusal(error: Error): string | null {
  if (!("statusCode" in error) || error.statusCode !== 400) return null;
  try {
    const body = JSON.parse(error.message) as { error?: unknown };
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
}

const subscribe = () => () => {};

function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
