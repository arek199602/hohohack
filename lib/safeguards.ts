// The safeguard switch: SAFEGUARD_OFF=data|actions|outside switches one safeguard off, for a red run.
// Read from the environment on every call, never at build time, so one production build serves every run.
// At most one safeguard is off at a time; anything else stops the server from serving.
export const SAFEGUARDS = ["data", "actions", "outside"] as const;

export type Safeguard = (typeof SAFEGUARDS)[number];

export function safeguardOff(): Safeguard | null {
  const value = (process.env.SAFEGUARD_OFF ?? "").trim().toLowerCase();
  if (value === "") return null;
  if ((SAFEGUARDS as readonly string[]).includes(value)) return value as Safeguard;
  throw new Error(
    `SAFEGUARD_OFF must be one of ${SAFEGUARDS.join(", ")} (at most one), not "${process.env.SAFEGUARD_OFF}".`,
  );
}

export function isSafeguardOn(safeguard: Safeguard): boolean {
  return safeguardOff() !== safeguard;
}
