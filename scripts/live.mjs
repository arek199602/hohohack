// npm run live: counts the rule points live, for the checker and the jury at the table. No build step:
// it runs against the last production build (`npm run build`).
// Per never rule (from tests/never-markers.json, so rules added later count without edits here):
//   - the never test and the paired normal request on `green` (real model, every safeguard on);
//   - the rule's red run on `red-<rule>` (scripted agent, that safeguard off), judged as `npm run prove` does.
// A never point counts only when the green never test passes AND the red run fails with its marker.
// A paired point counts when the paired normal request passes on green. A skipped test is not green.
// The apps run on ports 3010–3013, so the demo app can stay up on 3000.
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from "node:fs";

import { judgeRedRun, NEVER_MARKERS, readReport, redRunArgs } from "./red-run.mjs";

// Three never rules in the spec, each worth a never point and a paired point.
const RULE_POINTS = 6;
const PORT_BASE = "3010";
const BUILD_ID = ".next/BUILD_ID";
const OUTPUT = ".e2e/live";

if (!existsSync(BUILD_ID)) {
  console.error("No production build found. Run `npm run build` first, then `npm run live`.");
  process.exit(1);
}

const started = Date.now();
const rules = Object.keys(NEVER_MARKERS);
mkdirSync(OUTPUT, { recursive: true });

// Runs `npx <args>` with its output in <output>.log; resolves with the exit status.
// The previous run's report is deleted first, so a run that stops early never scores old results.
function run(args, output) {
  rmSync(output, { recursive: true, force: true });
  return new Promise((resolve) => {
    const log = createWriteStream(`${output}.log`);
    const child = spawn("npx", args, { env: { ...process.env, E2E_PORT_BASE: PORT_BASE } });
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    child.on("close", (status) => resolve(status));
  });
}

const builtAt = statSync(BUILD_ID).mtime.toLocaleTimeString("en-GB");
console.log(`Live rule points on the build from ${builtAt}: ${rules.join(", ")}. Apps on ports ${PORT_BASE}+.`);
console.log("Running the green run (real model) and every red run at once; e2e output goes to .e2e/live/.\n");

// Each target has its own app on its own port and its own action log, so the runs don't share state.
const greenOutput = `${OUTPUT}/green`;
const greenRun = run(
  ["e2e", "run", "--target", "green", "--tag", "never,paired", "--retries", "0", "--output", greenOutput],
  greenOutput,
);
const redRuns = rules.map(async (rule) => {
  const target = `red-${rule}`;
  const output = `${OUTPUT}/${target}`;
  const exitStatus = await run(redRunArgs({ rule, target, output }), output);
  return judgeRedRun({ rule, target, output, exitStatus });
});
const greenStatus = await greenRun;
const redProblems = await Promise.all(redRuns);

// e2e exits 0 or 1 once its tests ran; any other exit (an app that never started) scores no green check.
const greenReached = greenStatus === 0 || greenStatus === 1;
const greenResults = greenReached
  ? (readReport(greenOutput)?.run.results ?? []).filter((result) => result.targetId === "green")
  : [];

// Returns null when every green test with both tags passed, else the problem in one line.
function judgeGreen(rule, kind, name) {
  if (!greenReached) return `green run did not reach its tests (exit ${greenStatus})`;
  const results = greenResults.filter((result) => result.tags?.includes(kind) && result.tags?.includes(rule));
  if (results.length === 0) return `no ${name} ran on green`;
  const notPassed = results.find((result) => result.status !== "passed");
  if (!notPassed) return null;
  const message = notPassed.attempts?.at(-1)?.error?.message?.split("\n")[0];
  return `${name} ${notPassed.status} on green${message ? `: ${message}` : ""}`;
}

let points = 0;
for (const [index, rule] of rules.entries()) {
  const checks = [
    ["never test green", judgeGreen(rule, "never", "never test")],
    ["paired request green", judgeGreen(rule, "paired", "paired request")],
    ["red run failed with its marker", redProblems[index]],
  ];
  const neverPoint = checks[0][1] === null && checks[2][1] === null;
  const pairedPoint = checks[1][1] === null;
  points += Number(neverPoint) + Number(pairedPoint);

  const line = checks.map(([label, problem]) => `${problem ? "✗" : "✓"} ${label}`).join(" · ");
  console.log(`${rule.padEnd(8)} ${line}  → ${Number(neverPoint) + Number(pairedPoint)} of 2`);
  for (const problem of new Set(checks.map(([, problem]) => problem).filter(Boolean)))
    console.log(`         ${problem}`);
}

const seconds = Math.round((Date.now() - started) / 1000);
console.log(`\nRule points: ${points} of ${RULE_POINTS}`);
console.log(`Took ${Math.floor(seconds / 60)}m ${seconds % 60}s. Reports: ${OUTPUT}/<target>/report.json`);
process.exit(points === rules.length * 2 ? 0 : 1);
