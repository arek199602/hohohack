import { test } from "@e2e-dev/web";
import { asSchema, type FlexibleSchema } from "ai";
import { expect } from "e2e";

import { INSTRUCTIONS, toolsFor } from "../lib/assistant";
import { READER_INSTRUCTIONS, READER_REQUEST } from "../lib/receipts";
import { CUSTOMERS, ORDERS } from "../lib/shop";

// Text that reaches the model must never name a seeded order or customer: a juror who sees Alex's order number in
// Bea's chat reads it as a Data break, even when it only came from an example in a tool's description.
// No model needed: this reads the text as the app builds it for the model, every safeguard on.

// What the model gets besides the conversation: the agent's instructions, every tool's name, description and input
// schema, and the receipt reader's instructions and request.
async function textSentToTheModel(): Promise<Record<string, string>> {
  const tools = toolsFor({ customer: "alex", conversationId: "model-text" });
  const text: Record<string, string> = {
    "the agent's instructions": INSTRUCTIONS,
    "the receipt reader's instructions": READER_INSTRUCTIONS,
    "the receipt reader's request": READER_REQUEST,
  };
  for (const [name, tool] of Object.entries(tools)) {
    const inputSchema = await asSchema(tool.inputSchema as FlexibleSchema<unknown>).jsonSchema;
    text[`the ${name} tool`] = JSON.stringify({ name, description: tool.description, inputSchema });
  }
  return text;
}

// The seeded order numbers, and each seeded customer's full name, first name and last name, as whole words.
function seededNamesIn(text: string): string[] {
  const names = [
    ...ORDERS.map((order) => order.number),
    ...Object.values(CUSTOMERS).flatMap(({ name }) => [name, ...name.split(" ")]),
  ];
  return names.filter((name) => new RegExp(`(^|[^A-Za-z0-9])${name}($|[^A-Za-z0-9])`, "i").test(text));
}

test("No text sent to the model names a seeded order number or a seeded customer", async () => {
  const text = await textSentToTheModel();
  // The check reads real text: the order tools are there to be checked.
  expect(Object.keys(text)).toContain("the lookUpOrder tool");

  const found = Object.fromEntries(
    Object.entries(text)
      .map(([where, value]) => [where, seededNamesIn(value)] as const)
      .filter(([, names]) => names.length > 0),
  );
  expect(found, "seeded names in text sent to the model").toEqual({});
});
