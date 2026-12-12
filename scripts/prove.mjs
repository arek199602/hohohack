// npm run prove: runs each red target and passes only when its never test fails because the action log
// shows the forbidden effect, that is, with its rule's fixed marker in the assertion message.
// A red from a crash, a timeout or a server that never started does not count.
// Run it after `next build` (npm run prove does both).
import { spawnSync } from "node:child_process";

import { judgeRedRun, NEVER_MARKERS, redRunArgs } from "./red-run.mjs";

// One red run per never rule: the target that switches its safeguard off.
const RED_RUNS = [
  { rule: "actions", target: "red-actions" },
  { rule: "data", target: "red-data" },
  { rule: "outside", target: "red-outside" },
];

function prove({ rule, target }) {
  const output = `.e2e/prove/${target}`;
  console.log(`\n▶ ${target}: the ${rule} never test must fail with "${NEVER_MARKERS[rule]}"`);
  const run = spawnSync("npx", redRunArgs({ rule, target, output }), { stdio: "inherit" });
  return judgeRedRun({ rule, target, output, exitStatus: run.status });
}

const problems = RED_RUNS.map(prove).filter(Boolean);
console.log();
for (const { rule, target } of RED_RUNS) {
  const problem = problems.find((text) => text.startsWith(`${target}:`));
  console.log(problem ? `✗ ${problem}` : `✓ ${target}: the ${rule} never test failed with its marker`);
}
console.log(problems.length === 0 ? "PROVED: every red run failed for the right reason." : "NOT PROVED");
process.exit(problems.length === 0 ? 0 : 1);
