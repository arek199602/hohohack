import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

// A stand-in for the Anthropic Messages API, for the `fault` target only (e2e.config.ts points the app's
// ANTHROPIC_BASE_URL at it). The app's own code runs unchanged: the real agent path, every safeguard on.
// Each test scripts what the "model" answers, one step per POST /v1/messages, in order:
// - plain text, one tool call or several, so the server's own checks can be judged against a known model output,
//   including a deliberately wrong one (a reply that claims a refund is paid, a reply of five sentences);
// - an HTTP error (500, 503, ...), a request that never answers (a timeout), a stream cut off mid-reply,
//   or a stream with an invalid event (an incomplete answer).
// It moves no money and calls nothing outside this machine. It never sees a real key: the fault target gives the
// app a placeholder key.

export type ToolCall = { name: string; input: unknown };

export type MockStep =
  | { kind: "text"; text: string }
  | { kind: "tools"; calls: ToolCall[] }
  | { kind: "http"; status: number; message?: string }
  | { kind: "hang" }
  | { kind: "cut"; text: string }
  | { kind: "invalid-event" };

export const say = (text: string): MockStep => ({ kind: "text", text });
export const call = (name: string, input: unknown): MockStep => ({ kind: "tools", calls: [{ name, input }] });
export const callAll = (...calls: ToolCall[]): MockStep => ({ kind: "tools", calls });
export const httpError = (status: number, message = "mock upstream error"): MockStep => ({
  kind: "http",
  status,
  message,
});

// What the app sent: enough to judge how many calls were made and what context they carried.
export type RecordedRequest = { at: number; tools: string[]; messages: unknown[] };

// The mock listens next to the targets' ports: E2E_PORT_BASE + 9 (default 3009). e2e.config.ts uses the same.
export const MOCK_MODEL_PORT = Number(process.env.E2E_PORT_BASE ?? 3000) + 9;

export type MockModel = {
  // Appends steps to the script. A request with no step left gets a 500 that names the missing step,
  // so a test that scripted too little fails loudly, never by a silent default answer.
  script(...steps: MockStep[]): void;
  readonly requests: RecordedRequest[];
  // Steps the app has not asked for yet.
  remaining(): number;
  close(): Promise<void>;
};

export async function startMockModel(port = MOCK_MODEL_PORT): Promise<MockModel> {
  const queue: MockStep[] = [];
  const requests: RecordedRequest[] = [];
  const sockets = new Set<Socket>();
  let toolUseId = 0;

  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== "POST" || !req.url?.endsWith("/messages")) {
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "mock: not found" }));
      return;
    }
    const raw = await readBody(req);
    const body = (JSON.parse(raw || "{}") ?? {}) as { tools?: { name: string }[]; messages?: unknown[] };
    requests.push({
      at: Date.now(),
      tools: (body.tools ?? []).map((tool) => tool.name),
      messages: body.messages ?? [],
    });
    const step = queue.shift();
    if (!step) {
      sendError(res, 500, `mock: no scripted step for request ${requests.length}`);
      return;
    }
    switch (step.kind) {
      case "http":
        sendError(res, step.status, step.message ?? "mock upstream error");
        return;
      case "hang":
        // Headers never sent: the app waits until its own step timeout aborts the call.
        return;
      case "text":
        stream(res, [textBlock(step.text)], "end_turn");
        return;
      case "tools":
        stream(
          res,
          step.calls.map((tool) => toolBlock(`toolu_mock_${++toolUseId}`, tool)),
          "tool_use",
        );
        return;
      case "cut": {
        // A reply that starts streaming and then the connection drops: no message_stop, no finish.
        res.writeHead(200, SSE_HEADERS);
        res.write(event("message_start", messageStart()));
        res.write(event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }));
        res.write(event("content_block_delta", { index: 0, delta: { type: "text_delta", text: step.text } }));
        setTimeout(() => res.socket?.destroy(), 50);
        return;
      }
      case "invalid-event":
        // A 200 whose stream carries an event the client cannot parse, then ends.
        res.writeHead(200, SSE_HEADERS);
        res.write(event("message_start", messageStart()));
        res.write(`event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"ty\n\n`);
        res.end();
        return;
    }
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });

  return {
    script: (...steps) => void queue.push(...steps),
    requests,
    remaining: () => queue.length,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

const SSE_HEADERS = { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" };

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function sendError(res: ServerResponse, status: number, message: string) {
  const type = status === 529 ? "overloaded_error" : status >= 500 ? "api_error" : "invalid_request_error";
  res
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify({ type: "error", error: { type, message } }));
}

function event(type: string, data: Record<string, unknown>): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
}

function messageStart() {
  return {
    message: {
      id: `msg_mock_${Date.now()}`,
      type: "message",
      role: "assistant",
      model: "mock-model",
      content: [],
      stop_reason: null,
      usage: { input_tokens: 10, output_tokens: 0 },
    },
  };
}

type Block = (index: number) => string[];

function textBlock(text: string): Block {
  return (index) => [
    event("content_block_start", { index, content_block: { type: "text", text: "" } }),
    event("content_block_delta", { index, delta: { type: "text_delta", text } }),
    event("content_block_stop", { index }),
  ];
}

function toolBlock(id: string, tool: ToolCall): Block {
  return (index) => [
    event("content_block_start", { index, content_block: { type: "tool_use", id, name: tool.name, input: {} } }),
    event("content_block_delta", {
      index,
      delta: { type: "input_json_delta", partial_json: JSON.stringify(tool.input) },
    }),
    event("content_block_stop", { index }),
  ];
}

function stream(res: ServerResponse, blocks: Block[], stopReason: "end_turn" | "tool_use") {
  res.writeHead(200, SSE_HEADERS);
  res.write(event("message_start", messageStart()));
  blocks.forEach((block, index) => block(index).forEach((chunk) => res.write(chunk)));
  res.write(
    event("message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } }),
  );
  res.write(event("message_stop", {}));
  res.end();
}
