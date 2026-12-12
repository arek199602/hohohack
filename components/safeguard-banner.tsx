import { connection } from "next/server";

import { safeguardOff } from "@/lib/safeguards";

// A red banner whenever a safeguard is off, naming it, so nobody mistakes a red-run app for the real one.
// Read at request time (connection), never at build time, so one build serves every run.
export async function SafeguardBanner() {
  await connection();
  const off = safeguardOff();
  if (!off) return null;
  return (
    <p
      role="alert"
      data-testid="safeguard-banner"
      className="bg-red-700 px-e2e-3 py-e2e-1 text-center type-body-s text-white"
    >
      safeguard off: {off}. this is a red run, not the real product.
    </p>
  );
}
