// What a red run is and when it failed for the right reason, shared by `npm run prove` and `npm run live`.
// A red run counts only when its never test failed with its rule's fixed marker in the assertion message,
// so a red from a crash, a timeout or a server that never started does not count.
import { readFileSync } from "node:fs";

// One fixed marker per never rule. A rule added to this file is picked up by `npm run live` without edits.
export const NEVER_MARKERS = JSON.parse(readFileSync(new URL("../tests/never-markers.json", import.meta.url), "utf8"));

// The e2e arguments of a rule's red run: only its never test, run `repeats` times, no retries, its own report.
export function redRunArgs({ rule, target, output, repeats = 1 }) {
  return [
    "e2e",
    "run",
    "--target",
    target,
    "--tag",
    `never,${rule}`,
    "--tag-mode",
    "all",
    "--retries",
    "0",
    "--repeat-each",
    String(repeats),
    "--output",
    output,
  ];
}

// Reads `<output>/report.json`, or returns null when the run wrote none.
export function readReport(output) {
  try {
    return JSON.parse(readFileSync(`${output}/report.json`, "utf8"));
  } catch {
    return null;
  }
}

// Returns null when a test with these tags ran `repeats` times on the target, else the problem in one line.
// Each repeat is its own result in the report; tests the tag left out are in it once, as skipped and not selected.
export function missingRepeats({ results, repeats, name }) {
  const runs = new Map();
  for (const result of results) runs.set(result.testId, (runs.get(result.testId) ?? 0) + 1);
  if (runs.size === 0) return `no ${name} ran`;
  for (const count of runs.values()) if (count < repeats) return `${name} ran ${count} of ${repeats} times`;
  return null;
}

// Returns null when the red run failed for the right reason in every repeat, else the problem in one line.
export function judgeRedRun({ rule, target, output, exitStatus, repeats = 1 }) {
  const marker = NEVER_MARKERS[rule];
  if (exitStatus !== 1) return `${target}: e2e exited ${exitStatus}, not 1 (a failed test)`;

  const report = readReport(output);
  if (!report) return `${target}: no report at ${output}/report.json`;
  // Tests the tag left out are in the report as skipped; judge the never test of this rule only.
  const results = report.run.results.filter(
    (result) => result.targetId === target && result.tags?.includes("never") && result.tags?.includes(rule),
  );
  const missing = missingRepeats({ results, repeats, name: `${rule} never test` });
  if (missing) return `${target}: ${missing}`;
  for (const result of results) {
    const error = result.attempts?.at(-1)?.error;
    const message = error?.message ?? "";
    const run = repeats > 1 ? ` in repeat ${result.repeat + 1} of ${repeats}` : "";
    if (result.status !== "failed") return `${target}: the never test ${result.status}${run}, it did not fail`;
    if (!message.includes(marker))
      return `${target}: the never test failed without its marker${run}: ${message.split("\n")[0]}`;
  }
  return null;
}
