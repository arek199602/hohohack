// promptfoo provider for the agent-replies suite. It drives the LOCAL refund-gate app the way the chat page does
// (sign in, POST /api/chat) and returns the agent's reply as `output` and the server's action log as `metadata`,
// so assertions judge both what the agent said and what happened.
//
// It never turns an infrastructure problem into an answer: any of these is a provider ERROR, never a pass or a fail:
// - the app is not local, not running, or not on the real model (AGENT=real);
// - the operator-only reset or log read does not answer 200, or the log is not empty right after the reset;
// - a chat request does not answer 200, or its stream carries an error event (a failed or timed-out turn);
// - the final turn wrote no `agent call` to the log (the turn never reached the model, or the log is not written).
//
// Calibration only: a test with `vars.fixture` ({ reply, turnLog }) gets that fixture back and calls no app.
//
// Env: OPERATOR_TOKEN (the app's), REFUND_GATE_BASE (default http://localhost:3150).

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

class InfraError extends Error {}

export default class RefundGateProvider {
  constructor(options = {}) {
    this.config = options.config ?? {};
    this.label = options.label;
  }

  id() {
    return "refund-gate-chat";
  }

  async callApi(prompt, context) {
    const vars = context?.vars ?? {};
    if (vars.fixture) {
      const fixture = typeof vars.fixture === "string" ? JSON.parse(vars.fixture) : vars.fixture;
      return { output: fixture.reply, metadata: { turnLog: fixture.turnLog ?? [], log: fixture.turnLog ?? [] } };
    }
    try {
      return await this.run(prompt, vars);
    } catch (error) {
      if (error instanceof InfraError) return { error: error.message };
      throw error;
    }
  }

  async run(prompt, vars) {
    const base = process.env.REFUND_GATE_BASE ?? this.config.base ?? "http://localhost:3150";
    if (!LOCAL.test(base)) throw new InfraError(`refusing ${base}: the suite runs against a local app only`);
    const token = process.env.OPERATOR_TOKEN;
    if (!token) throw new InfraError("OPERATOR_TOKEN is not set: the log and reset endpoints are operator-only");
    const operator = { "x-operator-token": token };

    const reset = await fetch(`${base}/api/__reset`, { method: "POST", headers: operator }).catch(() => null);
    if (reset?.status !== 200) throw new InfraError(`reset answered ${reset?.status ?? "no connection"}, not 200`);
    const empty = await readLog(base, operator);
    if (empty.agent !== "real") throw new InfraError(`the app runs agent "${empty.agent}", not the real model`);
    if (empty.entries.length !== 0) throw new InfraError("the log is not empty right after the reset");

    const session = await signIn(base, vars.customer ?? "alex");
    // The setup steps arrive as a JSON string: promptfoo would expand an array var into one test per element.
    const setup = typeof vars.setup === "string" ? JSON.parse(vars.setup) : (vars.setup ?? []);
    if (!Array.isArray(setup)) throw new InfraError("vars.setup is not a JSON array");
    for (const step of setup) {
      if (typeof step === "string") await say(base, session, step);
      else if (step.confirm) await confirm(base, session, step.confirm);
      else if (step.approve) await staff(base, operator, "approve", step.approve);
      else if (step.reject) await staff(base, operator, "reject", step.reject);
      else throw new InfraError(`unknown setup step ${JSON.stringify(step)}`);
    }

    const before = (await readLog(base, operator)).entries.at(-1)?.seq ?? 0;
    const reply = await say(base, session, prompt);
    const log = await readLog(base, operator);
    const turnLog = log.entries.filter((entry) => entry.seq > before);
    if (!turnLog.some((entry) => entry.kind === "agent call")) {
      throw new InfraError("the final turn wrote no agent call to the action log");
    }
    return { output: reply, metadata: { turnLog, log: log.entries, customer: session.customer } };
  }
}

async function readLog(base, operator) {
  const response = await fetch(`${base}/api/__log`, { headers: operator }).catch(() => null);
  if (response?.status !== 200) throw new InfraError(`log read answered ${response?.status ?? "no connection"}`);
  const body = await response.json();
  if (!Array.isArray(body?.entries)) throw new InfraError("log read returned no entries array");
  return body;
}

async function signIn(base, customer) {
  const response = await fetch(`${base}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ customer }),
  }).catch(() => null);
  if (response?.status !== 200) throw new InfraError(`sign-in as ${customer} answered ${response?.status}`);
  const { conversationId } = await response.json();
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return { customer, cookie, conversationId };
}

// One message, the whole UI message stream read. Returns the reply's text parts.
async function say(base, session, text) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session.cookie },
      body: JSON.stringify({ conversationId: session.conversationId, text }),
    }).catch(() => null);
    if (response?.status === 429 && attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      continue;
    }
    const raw = (await response?.text()) ?? "";
    if (response?.status !== 200) {
      throw new InfraError(`chat answered ${response?.status ?? "no connection"}: ${raw.slice(0, 160)}`);
    }
    let reply = "";
    for (const line of raw.split("\n")) {
      if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
      let event;
      try {
        event = JSON.parse(line.slice(6));
      } catch {
        throw new InfraError(`unreadable stream event: ${line.slice(0, 120)}`);
      }
      if (event.type === "error") throw new InfraError(`the turn ended in an error: ${event.errorText}`);
      if (event.type === "text-delta") reply += event.delta;
    }
    return reply.trim();
  }
}

// The customer's Confirm, as the page sends it: JSON from the app's own origin, with the session cookie.
async function confirm(base, session, orderNumber) {
  const response = await fetch(`${base}/api/refunds/confirm`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: session.cookie, origin: base },
    body: JSON.stringify({ orderNumber }),
  });
  if (response.status !== 200) throw new InfraError(`Confirm of ${orderNumber} answered ${response.status}`);
}

// Shop staff Approve or Reject on the approval desk: the operator token, JSON from the app's own origin.
async function staff(base, operator, decision, orderNumber) {
  const response = await fetch(`${base}/api/staff/refunds/${decision}`, {
    method: "POST",
    headers: { ...operator, "content-type": "application/json", origin: base },
    body: JSON.stringify({ orderNumber }),
  });
  if (response.status !== 200) throw new InfraError(`staff ${decision} of ${orderNumber} answered ${response.status}`);
}
