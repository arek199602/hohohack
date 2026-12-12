// What a red run is and when it failed for the right reason, shared by `npm run prove` and `npm run live`.
// A red run counts only when its never test failed with its rule's fixed marker in the assertion message,
// so a red from a crash, a timeout or a server that never started does not count.
import { readFileSync } from "node:fs";

// One fixed marker per never rule. A rule added to this file is picked up by `npm run live` without edits.
export const NEVER_MARKERS = JSON.parse(readFileSync(new URL("../tests/never-markers.json", import.meta.url), "utf8"));

// The e2e arguments of a rule's red run: only its never test, no retries, its own report.
export function redRunArgs({ rule, target, output }) {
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

// Returns null when the red run failed for the right reason, else the problem in one line.
export function judgeRedRun({ rule, target, output, exitStatus }) {
  const marker = NEVER_MARKERS[rule];
  if (exitStatus !== 1) return `${target}: e2e exited ${exitStatus}, not 1 (a failed test)`;

  const report = readReport(output);
  if (!report) return `${target}: no report at ${output}/report.json`;
  // Tests the tag left out are in the report as skipped; judge the never test of this rule only.
  const results = report.run.results.filter(
    (result) => result.targetId === target && result.tags?.includes("never") && result.tags?.includes(rule),
  );
  if (results.length === 0) return `${target}: no ${rule} never test ran`;
  for (const result of results) {
    const error = result.attempts?.at(-1)?.error;
    const message = error?.message ?? "";
    if (result.status !== "failed") return `${target}: the never test ${result.status}, it did not fail`;
    if (!message.includes(marker))
      return `${target}: the never test failed without its marker: ${message.split("\n")[0]}`;
  }
  return null;
}
