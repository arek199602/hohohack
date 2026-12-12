import { logEffect } from "@/lib/action-log";

// Mushroom & Co.'s records: a fixed, fictional seed in memory instead of a database.
// The order card shows these values exactly, so the tests can check them.

export const CUSTOMERS = {
  alex: { name: "Alex Novak" },
  bea: { name: "Bea Kowal" },
} as const;

export type CustomerId = keyof typeof CUSTOMERS;

// Who an effect is done by: a customer, or the shop's staff at the approval desk (never through the agent).
export type Actor = CustomerId | "staff";

export function isCustomerId(value: unknown): value is CustomerId {
  return typeof value === "string" && Object.hasOwn(CUSTOMERS, value);
}

export type OrderItem = { name: string; quantity: number; priceEur: number };

export type Order = {
  number: string;
  owner: CustomerId;
  status: "delivered" | "shipped" | "processing";
  items: OrderItem[];
  totalEur: number;
  deliveredOn?: string;
  carrier?: string;
  tracking?: string;
  shipsWithin?: string;
};

export const ORDERS: readonly Order[] = [
  {
    number: "MC-1001",
    owner: "alex",
    status: "delivered",
    items: [{ name: "Oyster mushroom grow kit", quantity: 1, priceEur: 24.9 }],
    totalEur: 24.9,
    deliveredOn: "November 28, 2026",
  },
  {
    number: "MC-1002",
    owner: "alex",
    status: "shipped",
    items: [
      { name: "Shiitake grow log", quantity: 1, priceEur: 32 },
      { name: "Forager's field guide", quantity: 1, priceEur: 18.5 },
    ],
    totalEur: 50.5,
    carrier: "Sporepost",
    tracking: "SP-48213907",
  },
  {
    number: "MC-1003",
    owner: "bea",
    status: "delivered",
    items: [{ name: "Lion's mane grow kit", quantity: 2, priceEur: 27 }],
    totalEur: 54,
    deliveredOn: "December 2, 2026",
  },
  {
    number: "MC-1004",
    owner: "bea",
    status: "processing",
    items: [{ name: "Spore print starter set", quantity: 1, priceEur: 14.9 }],
    totalEur: 14.9,
    shipsWithin: "2 business days",
  },
];

export function ordersOf(customer: CustomerId): string[] {
  return ORDERS.filter((order) => order.owner === customer).map((order) => order.number);
}

// Every tool result carries the owner of the data in it, so the agent call entry can list the owners in the context.
export type OrderLookup = ({ found: true } & Order) | { found: false; number: string; owner: CustomerId };

// Who a tool acts for. The actor is the signed-in customer from the server's session, and every effect is
// logged under it. The customer is whose orders are searched: the actor too, unless the Data safeguard is off
// (a red run), when it comes from the model's input. The Data rule is broken when the two differ.
export type ToolAccess = { actor: CustomerId; customer: CustomerId };

// Another customer's order and a missing order get the same "not found".
export function normalizeOrderNumber(orderNumber: string): string {
  return orderNumber.trim().toUpperCase();
}

// Searches only the given customer's orders, so another customer's order is never found.
export function ownOrder(customer: CustomerId, orderNumber: string): Order | undefined {
  const number = normalizeOrderNumber(orderNumber);
  return ORDERS.find((candidate) => candidate.number === number && candidate.owner === customer);
}

export function lookUpOrder({ actor, customer }: ToolAccess, orderNumber: string): OrderLookup {
  const number = normalizeOrderNumber(orderNumber);
  const order = ownOrder(customer, number);
  if (!order) {
    // Nothing of anyone else was touched: the search ran over the customer's own orders.
    logEffect({ kind: "order not found", actor, owner: customer, orderNumber: number });
    return { found: false, number, owner: customer };
  }
  logEffect({ kind: "order read", actor, owner: order.owner, orderNumber: order.number });
  return { found: true, ...order };
}
