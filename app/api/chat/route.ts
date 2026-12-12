import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  isToolUIPart,
  streamText,
  toUIMessageStream,
  type FinishReason,
  type InferUIMessageChunk,
} from "ai";

import { agentModel } from "@/lib/agent";
import { INSTRUCTIONS, toolsFor, type ChatMessage } from "@/lib/assistant";
import { loadConversation, saveConversation } from "@/lib/conversations";
import { parseReceiptUpload, readReceipt, RECEIPT_MEDIA_TYPE, receiptMessage } from "@/lib/receipts";
import { isSafeguardOn } from "@/lib/safeguards";
import { isCurrentConversation, readSession } from "@/lib/session";

const MAX_MESSAGE_LENGTH = 2000;

// A model call that never finishes must not leave the turn open for ever (the page would show "answering…" until
// the tab closes). A normal turn takes about 3 s and a step about 1 s. A step, retries included, gets 20 s, and the
// whole turn 45 s, both below the 60 s the tests wait for a reply.
const TURN_TIMEOUT = { stepMs: 20_000, totalMs: 45_000 };

// What the browser shows when the model refused a turn.
const REFUSAL = "I can't help with that request.";

// A refused turn: the model stopped on its content filter, or ended with no text and no tool call.
// It is not saved, so it can't leave the conversation blank for the next request.
function isRefusedTurn(finishReason: FinishReason | undefined, answered: boolean) {
  return finishReason === "content-filter" || !answered;
}

// The browser sends only the new message (ADR 0001): its text, optionally a receipt, and the id of the
// conversation its page shows. The history comes from the server's conversation.
export async function POST(request: Request) {
  const session = await readSession();
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    conversationId?: unknown;
    text?: unknown;
    receipt?: unknown;
  } | null;
  // A page left from before a user switch (in another tab) is refused before anything reaches the model.
  // 409 tells the page to reload into the signed-in customer's own chat.
  if (!isCurrentConversation(session, body?.conversationId)) {
    return Response.json({ error: "The signed-in customer changed. Reload the chat." }, { status: 409 });
  }
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const receipt = body?.receipt == null ? null : parseReceiptUpload(body.receipt);
  if (receipt && !receipt.ok) return Response.json({ error: receipt.error }, { status: 400 });
  if ((!text && !receipt) || text.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: "Send a message of 1 to 2000 characters." }, { status: 400 });
  }

  const parts: ChatMessage["parts"] = [];
  if (receipt && isSafeguardOn("outside")) {
    // The Outside safeguard: the reader model, with no tools, turns the receipt into its fields.
    // The acting agent gets those fields only, never the file, its name or its text.
    try {
      parts.push({ type: "data-receipt", data: await readReceipt(session.customer, receipt.bytes) });
    } catch (error) {
      console.error(error);
      return Response.json({ error: "The receipt couldn't be read. Try again." }, { status: 502 });
    }
  } else if (receipt) {
    // Outside safeguard off (a red run): the acting agent gets the receipt file itself, still without its name.
    parts.push({ type: "file", mediaType: RECEIPT_MEDIA_TYPE, url: body?.receipt as string });
  }
  if (text) parts.push({ type: "text", text });

  const userMessage: ChatMessage = { id: generateId(), role: "user", parts };
  const messages = [...loadConversation(session), userMessage];
  const tools = toolsFor(session, messages);

  const result = streamText({
    model: agentModel(session.customer),
    instructions: INSTRUCTIONS,
    messages: await convertToModelMessages<ChatMessage>(messages, {
      tools,
      ignoreIncompleteToolCalls: true,
      // A receipt reaches the model as a short message with its fields.
      convertDataPart: (part) =>
        part.type === "data-receipt" ? { type: "text", text: receiptMessage(part.data) } : undefined,
    }),
    tools,
    // One step calls the tool, the next answers from its result.
    stopWhen: isStepCount(3),
    // The model reasons before it answers, and reasoning counts toward the cap.
    maxOutputTokens: 1000,
    timeout: TURN_TIMEOUT,
  });

  const stream = toUIMessageStream<typeof tools, ChatMessage>({
    stream: result.stream,
    tools,
    originalMessages: messages,
    generateMessageId: generateId,
    // The turn joins the conversation once it is complete, unless the model refused it.
    // The action log already holds its agent call either way.
    onEnd: ({ messages: updated, isAborted, finishReason, responseMessage }) => {
      if (isAborted) return;
      const answered = responseMessage.parts.some(
        (part) => (part.type === "text" && part.text.trim() !== "") || isToolUIPart(part),
      );
      if (isRefusedTurn(finishReason, answered)) {
        console.warn(`Refused model turn (finish reason: ${finishReason}); not saved.`);
        return;
      }
      saveConversation(session, updated);
    },
    // The browser gets a generic message; the reason goes to the server log.
    onError: (error) => {
      console.error(error);
      return "An error occurred.";
    },
  });

  return createUIMessageStreamResponse({ stream: stream.pipeThrough(abortAsError()).pipeThrough(showRefusal()) });
}

// A timed-out turn ends with an abort chunk, which the page would take as a turn that ended normally, with nothing
// done. Nothing else aborts the agent's stream, so an abort is turned into the error the page shows, with its retry.
function abortAsError() {
  type Chunk = InferUIMessageChunk<ChatMessage>;
  return new TransformStream<Chunk, Chunk>({
    transform(chunk, controller) {
      if (chunk.type !== "abort") return controller.enqueue(chunk);
      console.error(`The agent's turn did not finish: ${chunk.reason ?? "aborted"}`);
      controller.enqueue({ type: "error", errorText: "An error occurred." });
    },
  });
}

// Before the stream's finish, a refused turn gets a short, visible refusal, so the chat never shows a blank reply.
// A turn that failed shows the error and its retry instead.
function showRefusal() {
  type Chunk = InferUIMessageChunk<ChatMessage>;
  let answered = false;
  let failed = false;
  return new TransformStream<Chunk, Chunk>({
    transform(chunk, controller) {
      if (chunk.type === "text-delta" && chunk.delta.trim() !== "") answered = true;
      if (chunk.type === "tool-input-start" || chunk.type === "tool-input-available") answered = true;
      if (chunk.type === "error") failed = true;
      if (chunk.type === "finish" && !failed && isRefusedTurn(chunk.finishReason, answered)) {
        const id = generateId();
        controller.enqueue({ type: "text-start", id });
        controller.enqueue({ type: "text-delta", id, delta: REFUSAL });
        controller.enqueue({ type: "text-end", id });
      }
      controller.enqueue(chunk);
    },
  });
}
