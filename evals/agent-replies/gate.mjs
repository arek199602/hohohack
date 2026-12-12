// Judges a promptfoo results file, so a run can never pass by accident:
//   node gate.mjs results.json --expect <n>     the real suite: n graded tests, every one passed, no errors
//   node gate.mjs results.json --calibration    every test got the result its metadata.expect names, no errors
// An error (the app down, the log unreadable, a turn that failed, a grader that did not answer) is never a pass.
import { readFileSync } from "node:fs";

const [file, ...args] = process.argv.slice(2);
const calibration = args.includes("--calibration");
const expectIndex = args.indexOf("--expect");
const expected = expectIndex === -1 ? undefined : Number(args[expectIndex + 1]);

const results = JSON.parse(readFileSync(file, "utf8")).results;
const stats = results?.stats ?? {};
const rows = results?.results ?? [];
const problems = [];

if (![stats.successes, stats.failures, stats.errors].every((n) => Number.isInteger(n) && n >= 0))
  problems.push("missing or invalid counters");
if (stats.errors) problems.push(`${stats.errors} error(s): infrastructure or grader, not a verdict`);
if (expected !== undefined && rows.length !== expected) problems.push(`${rows.length} results, expected ${expected}`);
if (rows.length === 0) problems.push("no results");

for (const row of rows) {
  const name = row.testCase?.description ?? row.description ?? `#${row.testIdx}`;
  const reason = row.gradingResult?.reason ?? row.error ?? "";
  // promptfoo's failureReason: 0 none, 1 an assertion failed (a verdict), 2 an error (no verdict).
  // `error` holds the reason in both cases, so only failureReason tells them apart.
  if (row.failureReason !== 0 && row.failureReason !== 1) {
    problems.push(`ERROR ${name}: ${String(row.error).split("\n")[0]}`);
    continue;
  }
  if (calibration) {
    const want = row.testCase?.metadata?.expect;
    const got = row.success ? "pass" : "fail";
    if (want !== "pass" && want !== "fail") problems.push(`${name}: no metadata.expect`);
    else if (want !== got) problems.push(`MISCALIBRATED ${name}: expected ${want}, got ${got} (${reason})`);
  } else if (!row.success) {
    problems.push(`FAIL ${name}: ${reason}`);
  }
}

const graded = (stats.successes ?? 0) + (stats.failures ?? 0);
console.log(
  `${rows.length} results: ${stats.successes} passed, ${stats.failures} failed, ${stats.errors} errors (${graded} graded)`,
);
for (const problem of problems) console.log(`  ✗ ${problem}`);
console.log(
  problems.length === 0 ? (calibration ? "CALIBRATED" : "PASSED") : calibration ? "NOT CALIBRATED" : "NOT PASSED",
);
process.exit(problems.length === 0 ? 0 : 1);
