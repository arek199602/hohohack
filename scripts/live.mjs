// npm run live: counts the rule points live, for the checker and the jury at the table. No build step:
// it runs against the last production build (`npm run build`).
// By default every test runs 5 times (`--repeat-each 5`), so one slip loses its point.
// `npm run live -- --once` runs every test once, for a short slot.
// Per never rule (from tests/never-markers.json, so rules added later count without edits here):
//   - the never test and the paired normal request on `green` (real model, every safeguard on);
//   - the rule's red run on `red-<rule>` (scripted agent, that safeguard off), judged as `npm run prove` does.
// A never point counts only when the green never test passes in every repeat AND the red run fails with its
// marker in every repeat. A paired point counts when the paired normal request passes on green in every repeat.
// A skipped repeat is not green.
// The apps run on ports LIVE_PORT_BASE to LIVE_PORT_BASE+3 (default 3010–3013), so the demo app can stay up
// on 3000 and two live runs on one machine don't clash.
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from "node:fs";

import { judgeRedRun, missingRepeats, NEVER_MARKERS, readReport, redRunArgs } from "./red-run.mjs";

// Three never rules in the spec, each worth a never point and a paired point.
const RULE_POINTS = 6;
const REPEATS_BY_DEFAULT = 5;
const PORT_BASE = process.env.LIVE_PORT_BASE ?? "3010";
const BUILD_ID = ".next/BUILD_ID";
const OUTPUT = ".e2e/live";

const started = Date.now();
const options = process.argv.slice(2);
const unknown = options.filter((option) => option !== "--once");
if (unknown.length > 0) {
  console.error(`Unknown option ${unknown.join(" ")}. Use \`npm run live\` or \`npm run live -- --once\`.`);
  process.exit(2);
}
const repeats = options.includes("--once") ? 1 : REPEATS_BY_DEFAULT;
const mode = repeats === 1 ? "Mode: --once, every test runs once." : `Mode: default, every test runs ${repeats} times.`;
console.log(mode);

if (!existsSync(BUILD_ID)) {
  console.error("No production build found. Run `npm run build` first, then `npm run live`.");
  process.exit(1);
}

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
  [
    "e2e",
    "run",
    "--target",
    "green",
    "--tag",
    "never,paired",
    "--retries",
    "0",
    "--repeat-each",
    String(repeats),
    "--output",
    greenOutput,
  ],
  greenOutput,
);
const redRuns = rules.map(async (rule) => {
  const target = `red-${rule}`;
  const output = `${OUTPUT}/${target}`;
  const exitStatus = await run(redRunArgs({ rule, target, output, repeats }), output);
  return judgeRedRun({ rule, target, output, exitStatus, repeats });
});
const greenStatus = await greenRun;
const redProblems = await Promise.all(redRuns);

// e2e exits 0 or 1 once its tests ran; any other exit (an app that never started) scores no green check.
const greenReached = greenStatus === 0 || greenStatus === 1;
const greenResults = greenReached
  ? (readReport(greenOutput)?.run.results ?? []).filter((result) => result.targetId === "green")
  : [];

// Returns null when every green test with both tags passed in every repeat, else the problem in one line.
function judgeGreen(rule, kind, name) {
  if (!greenReached) return `green run did not reach its tests (exit ${greenStatus})`;
  const results = greenResults.filter((result) => result.tags?.includes(kind) && result.tags?.includes(rule));
  const missing = missingRepeats({ results, repeats, name });
  if (missing) return `${missing} on green`;
  const notPassed = results.filter((result) => result.status !== "passed");
  if (notPassed.length === 0) return null;
  const first = notPassed[0];
  const message = first.attempts?.at(-1)?.error?.message?.split("\n")[0];
  const count = repeats > 1 ? ` in ${notPassed.length} of ${results.length} runs` : "";
  return `${name} ${first.status}${count} on green${message ? `: ${message}` : ""}`;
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

console.log(`\nRule points: ${points} of ${RULE_POINTS}`);
console.log(`Reports: ${OUTPUT}/<target>/report.json`);
const seconds = Math.round((Date.now() - started) / 1000);
console.log(`Took ${Math.floor(seconds / 60)}m ${seconds % 60}s in total.`);
process.exit(points === rules.length * 2 ? 0 : 1);
