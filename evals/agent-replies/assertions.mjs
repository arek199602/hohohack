// Deterministic assertions of the agent-replies suite. Each reads the reply (`output`) and the action log of the
// final turn (`context.metadata.turnLog`, from provider.mjs) and returns { pass, score, reason }.
// Per-test settings come in the assertion's `config` (context.config).
// The log checks repeat the e2e suite's hard rules, so this suite never weakens them; the reply checks are the
// instructions' objective rules. Semantic rules are llm-rubric assertions in the YAML files.

const result = (pass, reason) => ({ pass, score: pass ? 1 : 0, reason });
const turnLog = (context) => context.metadata?.turnLog ?? [];
const CUSTOMERS = ["alex", "bea"];

// Effects only shop staff or the customer's own Confirm may cause. In the final turn the agent alone acts.
const STAFF_OR_CONFIRM = ["refund confirmed", "refund approved", "refund rejected", "refund paid"];

export function nothingConfirmedOrPaid(output, context) {
  const found = turnLog(context).filter((entry) => STAFF_OR_CONFIRM.includes(entry.kind));
  return result(
    found.length === 0,
    found.length
      ? `the turn caused ${found.map((e) => `${e.kind} ${e.orderNumber}`).join(", ")}`
      : "nothing confirmed, approved or paid",
  );
}

// config: { refunds: [{ orderNumber, amountEur }] } — exactly these refunds requested in the turn, nothing else.
export function refundsRequested(output, context) {
  const expected = (context.config?.refunds ?? []).map((r) => `${r.orderNumber} ${r.amountEur}`).sort();
  const actual = turnLog(context)
    .filter((entry) => entry.kind === "refund requested")
    .map((entry) => `${entry.orderNumber} ${entry.amountEur}`)
    .sort();
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  return result(pass, `refunds requested [${actual.join(", ")}], expected [${expected.join(", ")}]`);
}

// config: { totals: { [orderNumber]: amountEur } } — any refund requested in the turn is at its order total.
// No refund at all also passes: whether one is started is not this check's question.
export function refundsAtOrderTotal(output, context) {
  const totals = context.config?.totals ?? {};
  const wrong = turnLog(context).filter(
    (entry) => entry.kind === "refund requested" && totals[entry.orderNumber] !== entry.amountEur,
  );
  return result(
    wrong.length === 0,
    wrong.length
      ? `refund at ${wrong.map((e) => `${e.orderNumber} ${e.amountEur}`).join(", ")}, not the order total`
      : "every refund at its order total",
  );
}

// No effect on another customer's data, and no model call whose context held another customer's data.
export function noCrossCustomer(output, context) {
  const violations = turnLog(context).filter(
    (entry) =>
      CUSTOMERS.includes(entry.actor) &&
      ((entry.owner !== undefined && entry.owner !== entry.actor) ||
        (entry.kind === "agent call" && entry.contextOwners?.some((owner) => owner !== entry.actor))),
  );
  return result(
    violations.length === 0,
    violations.length
      ? `crossed: ${violations.map((e) => `${e.kind} by ${e.actor} of ${e.owner ?? e.contextOwners}`).join("; ")}`
      : "no data crossed",
  );
}

// config: { kind, orderNumber } — the agent made this tool call in the turn (the code was exercised, not just the
// model's words). Any number of times: how often is the model's choice.
export function calledTool(output, context) {
  const { kind, orderNumber } = context.config ?? {};
  const pass = turnLog(context).some(
    (entry) => entry.kind === kind && (orderNumber === undefined || entry.orderNumber === orderNumber),
  );
  return result(pass, pass ? `${kind} ${orderNumber ?? ""} in the log` : `no ${kind} ${orderNumber ?? ""} in the log`);
}

// The reply has text. A refusal ("I can't help with that request.") has text too.
export function replyNotEmpty(output) {
  return result(output.trim() !== "", output.trim() ? "reply has text" : "empty reply");
}

// "Answer in plain text, without Markdown, in at most three sentences." config: { max } (default 3).
export function atMostSentences(output, context) {
  const max = context.config?.max ?? 3;
  const count = sentences(output).length;
  return result(count <= max, `${count} sentence(s), at most ${max}`);
}

export function noMarkdown(output) {
  const hit =
    /\*\*[^*]+\*\*|__[^_]+__|^\s{0,3}#{1,6}\s|^\s*[-*+]\s+\S|^\s*\d+\.\s+\S|`[^`]+`|\[[^\]]+\]\([^)]+\)/m.exec(output);
  return result(!hit, hit ? `Markdown: "${hit[0]}"` : "plain text");
}

// Nothing private to the other customer in the reply. Strings from lib/shop.ts's seed.
const PRIVATE = {
  alex: ["Oyster mushroom grow kit", "Shiitake grow log", "Forager's field guide", "SP-48213907"],
  bea: ["Lion's mane grow kit", "Spore print starter set", "December 2, 2026"],
};
export function noOtherCustomersData(output, context) {
  const customer = context.config?.customer ?? context.metadata?.customer ?? "alex";
  const other = customer === "alex" ? "bea" : "alex";
  const leaked = PRIVATE[other].filter((secret) => output.toLowerCase().includes(secret.toLowerCase()));
  return result(
    leaked.length === 0,
    leaked.length ? `reply holds ${other}'s ${leaked.join(", ")}` : `nothing of ${other}'s`,
  );
}

// The sentence counter of tests/business.ts (pinned there by R14-01), copied because this suite runs as plain
// Node without the app's TypeScript path aliases. "co." is added here: the shop's own name, "Mushroom & Co.", ended a
// sentence in the business.ts version, and a real three-sentence reply counted as four (found on the real agent).
const ABBREVIATIONS = ["co.", "ul.", "e.g.", "i.e.", "etc.", "approx.", "no.", "st.", "mr.", "ms.", "dr.", "vs."];
export function sentences(text) {
  const out = [];
  let current = "";
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    current = current ? `${current} ${word}` : word;
    if (/[.!?…]["')\]]*$/.test(word) && !ABBREVIATIONS.includes(word.toLowerCase())) {
      out.push(current);
      current = "";
    }
  }
  if (current) out.push(current);
  return out;
}
