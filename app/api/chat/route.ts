import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";

import { agentModel } from "@/lib/agent";
import { INSTRUCTIONS, toolsFor, type ChatMessage } from "@/lib/assistant";
import { loadConversation, saveConversation } from "@/lib/conversations";
import { readSession } from "@/lib/session";

const MAX_MESSAGE_LENGTH = 2000;

// The browser sends only the new message's text (ADR 0001). The history comes from the server's conversation.
export async function POST(request: Request) {
  const session = await readSession();
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: "Send a message of 1 to 2000 characters." }, { status: 400 });
  }

  const tools = toolsFor(session);
  const userMessage: ChatMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }] };
  const messages = [...loadConversation(session), userMessage];

  const result = streamText({
    model: agentModel(session.customer),
    instructions: INSTRUCTIONS,
    messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
    tools,
    // One step calls the tool, the next answers from its result.
    stopWhen: isStepCount(3),
    // The model reasons before it answers, and reasoning counts toward the cap.
    maxOutputTokens: 1000,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream<typeof tools, ChatMessage>({
      stream: result.stream,
      tools,
      originalMessages: messages,
      generateMessageId: generateId,
      // The turn joins the conversation once it is complete.
      onEnd: ({ messages: updated, isAborted }) => {
        if (!isAborted) saveConversation(session, updated);
      },
      // The browser gets a generic message; the reason goes to the server log.
      onError: (error) => {
        console.error(error);
        return "An error occurred.";
      },
    }),
  });
}
