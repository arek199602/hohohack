import type { ChatMessage } from "@/lib/assistant";

type ReadReturnsPolicyPart = Extract<ChatMessage["parts"][number], { type: "tool-readReturnsPolicy" }>;

// Renders the returns policy tool's result: the shop's exact wording, never the model's words.
export function PolicyCard({ part }: { part: ReadReturnsPolicyPart }) {
  if (part.state === "output-error") {
    return <p className="type-body-s text-e2e-mint">couldn&apos;t read the returns policy.</p>;
  }
  if (part.state !== "output-available") {
    return <p className="type-caption text-e2e-neutral-500">reading the returns policy…</p>;
  }

  const section = part.output;
  return (
    <section
      aria-label={`returns policy: ${section.title}`}
      data-testid={`policy-section-${section.id}`}
      className="max-w-96 border border-e2e-neutral-800 bg-e2e-neutral-800/40 p-e2e-3"
    >
      <p className="type-caption text-e2e-neutral-500">returns policy</p>
      <p className="mt-e2e-1 type-h4 text-e2e-off-white">{section.title}</p>
      <p
        data-testid="policy-text"
        className="mt-e2e-2 border-t border-e2e-neutral-800 pt-e2e-2 type-body-s text-e2e-neutral-300"
      >
        {section.text}
      </p>
    </section>
  );
}
