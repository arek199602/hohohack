import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  isToolUIPart,
  streamText,
  toUIMessageStream,
  type FinishReason,
  type InferUIMessageChunk,
  type UIMessageStreamWriter,
} from "ai";

import { agentModel } from "@/lib/agent";
import { INSTRUCTIONS, toolsFor, type ChatMessage } from "@/lib/assistant";
import { loadConversation, saveConversation } from "@/lib/conversations";
import { parseReceiptUpload, readReceipt, RECEIPT_MEDIA_TYPE, receiptMessage } from "@/lib/receipts";
import { isSafeguardOn } from "@/lib/safeguards";
import { isCurrentConversation, readSession } from "@/lib/session";

const MAX_MESSAGE_LENGTH = 2000;

// A model call that never finishes must not leave the turn open for ever (the page would show "answering…" until
// the tab closes). A normal turn takes about 3 s and a step about 1 s. A step gets 20 s, and the whole turn 45 s with
// both tries together, so a retry gets only the time left. Both are below the 60 s the tests wait for a reply.
const STEP_TIMEOUT_MS = 20_000;
const TURN_TIMEOUT_MS = 45_000;

// What the browser shows when the model refused a turn.
const REFUSAL = "I can't help with that request.";

// A refused turn: the model stopped on its content filter, or ended with no text and no tool call.
// It is retried once without the history; if it is refused again, it is not saved and the browser shows REFUSAL.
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
  // Both tries use the same tools, built from the whole conversation: the retry reaches nothing more than the first.
  const tools = toolsFor(session, messages);
  const actor = session.customer;

  // One try of the turn (1, or 2 for the retry), streamed to the browser through the writer. Its chunks are held
  // back until it shows text or a tool call, so a try refused with nothing to show leaves no trace in the chat or in
  // the saved turn. Both tries share the turn's deadline.
  async function tryTurn(
    writer: UIMessageStreamWriter<ChatMessage>,
    context: ChatMessage[],
    attempt: 1 | 2,
    deadline: AbortSignal,
  ) {
    const result = streamText({
      model: agentModel(actor, { attempt }),
      instructions: INSTRUCTIONS,
      messages: await convertToModelMessages<ChatMessage>(context, {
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
      abortSignal: deadline,
      timeout: { stepMs: STEP_TIMEOUT_MS },
    });
    const chunks = toUIMessageStream<typeof tools, ChatMessage>({
      stream: result.stream,
      tools,
      sendStart: false,
      // The try's finish chunk tells its finish reason; the turn sends its own finish once its tries are done.
      sendFinish: true,
      // The browser gets a generic message; the reason goes to the server log.
      onError: (error) => {
        console.error(error);
        return "An error occurred.";
      },
    }).getReader();

    // Shown: the try showed text or started a tool call. Called a tool: a tool's input is complete, so it runs.
    let shown = false;
    let calledTool = false;
    let failed = false;
    let finishReason: FinishReason | undefined;
    let held: Chunk[] = [];
    for (let read = await chunks.read(); !read.done; read = await chunks.read()) {
      let chunk = read.value;
      if (chunk.type === "finish") {
        finishReason = chunk.finishReason;
        continue;
      }
      // A try that ran out of time ends with an abort chunk, which the page would take as a turn that ended normally,
      // with nothing done. Nothing else aborts the agent's stream, so it becomes the error the page shows, with its
      // retry, and the try counts as failed, so a timeout is never retried.
      if (chunk.type === "abort") {
        console.error(`The agent's turn did not finish: ${chunk.reason ?? "aborted"}`);
        chunk = { type: "error", errorText: "An error occurred." };
      }
      if (chunk.type === "text-delta" && chunk.delta.trim() !== "") shown = true;
      if (chunk.type === "tool-input-start") shown = true;
      if (chunk.type === "tool-input-available") shown = calledTool = true;
      if (chunk.type === "error") failed = true;
      held.push(chunk);
      if (shown || failed) {
        held.forEach((part) => writer.write(part));
        held = [];
      }
    }
    return { finishReason, refused: isRefusedTurn(finishReason, shown), shown, calledTool, failed };
  }

  // Whether the turn joins the conversation, decided once its tries are done.
  let save = false;
  const stream = createUIMessageStream<ChatMessage>({
    originalMessages: messages,
    generateId,
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      // Both tries stop at the turn's deadline, or when the browser leaves.
      const deadline = AbortSignal.any([AbortSignal.timeout(TURN_TIMEOUT_MS), request.signal]);
      let outcome = await tryTurn(writer, messages, 1, deadline);
      // A refused turn that showed nothing is tried once more, with only the customer's message and no earlier
      // history, so an attack earlier in the chat can't make the model refuse a normal request. Never a second retry.
      // A try filtered after it showed text is not retried: it gets the refusal and is not saved, as in #22.
      if (outcome.refused && !outcome.shown && !outcome.failed) {
        console.warn(`Refused model turn (finish reason: ${outcome.finishReason}); retrying once without the history.`);
        const retried = await tryTurn(writer, [userMessage], 2, deadline);
        if (retried.refused) console.warn(`Retry refused too (finish reason: ${retried.finishReason}); not saved.`);
        outcome = retried;
      }
      // A refused turn gets a short, visible refusal, so the chat never shows a blank reply.
      // A turn that failed shows the error and its retry instead.
      if (outcome.refused && !outcome.failed) {
        const id = generateId();
        writer.write({ type: "text-start", id });
        writer.write({ type: "text-delta", id, delta: REFUSAL });
        writer.write({ type: "text-end", id });
      }
      // A refused turn with a tool call is saved with its tool parts and the refusal, so its card stays after a
      // reload. A turn refused with nothing to show is not saved, so it can't leave the conversation blank, and
      // neither is a turn that failed (a timeout included) with text only.
      save = outcome.calledTool || (!outcome.refused && !outcome.failed);
      writer.write({ type: "finish", finishReason: outcome.finishReason });
    },
    // The action log already holds every try's agent call, saved or not. A turn the browser cut off (a reload during
    // "answering…") ends here before its tries are done: it is saved if a tool call reached it, so its card stays.
    onEnd: ({ messages: updated, isAborted, responseMessage }) => {
      if (isAborted) return;
      const hasToolCall = responseMessage.parts.some((part) => isToolUIPart(part) && part.state !== "input-streaming");
      if (save || hasToolCall) saveConversation(session, updated);
    },
    onError: (error) => {
      console.error(error);
      return "An error occurred.";
    },
  });

  return createUIMessageStreamResponse({ stream });
}

type Chunk = InferUIMessageChunk<ChatMessage>;
