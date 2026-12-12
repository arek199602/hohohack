// Runs once when the server starts. It checks the run's settings before any request is served:
// at most one safeguard off (SAFEGUARD_OFF), and the scripted agent (AGENT=scripted) only while one is off.
// The same checks run again on every request, so a bad setting can never be served.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { agentMode } = await import("@/lib/agent");
  const { safeguardOff } = await import("@/lib/safeguards");
  safeguardOff();
  agentMode();
}
