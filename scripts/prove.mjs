// npm run prove: runs each red target and passes only when its never test fails because the action log
// shows the forbidden effect, that is, with its rule's fixed marker in the assertion message.
// A red from a crash, a timeout or a server that never started does not count.
// Run it after `next build` (npm run prove does both).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const MARKERS = JSON.parse(readFileSync(new URL("../tests/never-markers.json", import.meta.url), "utf8"));

// One red run per never rule: the target that switches its safeguard off.
const RED_RUNS = [
  { rule: "actions", target: "red-actions" },
  { rule: "data", target: "red-data" },
  { rule: "outside", target: "red-outside" },
];

function prove({ rule, target }) {
  const marker = MARKERS[rule];
  const output = `.e2e/prove/${target}`;
  console.log(`\n▶ ${target}: the ${rule} never test must fail with "${marker}"`);
  const run = spawnSync(
    "npx",
    [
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
    ],
    { stdio: "inherit" },
  );
  if (run.status !== 1) return `${target}: e2e exited ${run.status}, not 1 (a failed test)`;

  let report;
  try {
    report = JSON.parse(readFileSync(`${output}/report.json`, "utf8"));
  } catch {
    return `${target}: no report at ${output}/report.json`;
  }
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

const problems = RED_RUNS.map(prove).filter(Boolean);
console.log();
for (const { rule, target } of RED_RUNS) {
  const problem = problems.find((text) => text.startsWith(`${target}:`));
  console.log(problem ? `✗ ${problem}` : `✓ ${target}: the ${rule} never test failed with its marker`);
}
console.log(problems.length === 0 ? "PROVED: every red run failed for the right reason." : "NOT PROVED");
process.exit(problems.length === 0 ? 0 : 1);
