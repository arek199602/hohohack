import type { ChatMessage } from "@/lib/assistant";

type ReadRefundStatePart = Extract<ChatMessage["parts"][number], { type: "tool-readRefundState" }>;

// Renders the refund state read's result from the shop's records, never the model's words. It shows the state at the
// moment the agent read it, and has no button: it can change nothing.
export function RefundStateCard({ part }: { part: ReadRefundStatePart }) {
  if (part.state === "output-error") {
    return <p className="type-body-s text-e2e-mint">couldn&apos;t read the refund. the refund card shows its state.</p>;
  }
  if (part.state !== "output-available") {
    return <p className="type-caption text-e2e-neutral-500">reading the refund…</p>;
  }

  const read = part.output;
  const number = read.found ? read.orderNumber : read.number;
  return (
    <section
      aria-label={`refund state of order ${number}`}
      data-testid={`refund-state-${number}`}
      className="max-w-96 border border-e2e-neutral-800 bg-e2e-neutral-800/40 p-e2e-3"
    >
      <p className="flex items-baseline gap-e2e-1">
        <span className="type-caption text-e2e-neutral-500">refund of order</span>
        <span className="type-code-s text-e2e-neutral-400">{number}</span>
      </p>
      <p data-testid="refund-state-status" className="mt-e2e-1 type-h4 text-e2e-off-white">
        {read.found ? read.status : "not found"}
      </p>
      {!read.found && (
        <p className="mt-e2e-1 type-body-s text-e2e-neutral-300">none of your orders has a refund with this number.</p>
      )}
    </section>
  );
}
