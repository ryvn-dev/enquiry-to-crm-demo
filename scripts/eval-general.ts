// Runs all sample emails through the full pipeline in replay mode and
// compares the result with the hand-written answers in samples/expected.json.
//
// Usage: npm run eval            print the report (scripts/eval.ts runs this file)
//        npm run eval -- --out proof/eval-output.txt   also save it to a file

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadSampleEmails } from "../lib/emails.ts";
import { processEmail, type ProcessedEnquiry } from "../lib/pipeline.ts";
import { ReplayProvider } from "../lib/providers/replay.ts";
import { COMPARISON_RULES, SCORED_FIELDS, scoreExtraction, type ExpectedCase, type FieldResult, type ScoredField } from "../lib/eval/score.ts";
import { ROUTE_LABELS, type Route } from "../lib/route.ts";
import { projectRoot } from "../lib/paths.ts";

const outIndex = process.argv.indexOf("--out");
const outFile = outIndex >= 0 ? process.argv[outIndex + 1] : undefined;

const lines: string[] = [];
const say = (s = "") => lines.push(s);
const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`);
const pad = (s: string, n: number) => s.padEnd(n);

const expectedFile = JSON.parse(readFileSync(path.join(projectRoot(), "samples", "expected.json"), "utf8")) as { cases: ExpectedCase[] };
const cases = new Map(expectedFile.cases.map((c) => [c.id, c]));
const emails = loadSampleEmails();
const provider = new ReplayProvider();

const fieldCorrect = new Map<ScoredField, number>(SCORED_FIELDS.map((f) => [f, 0]));
let withValue = 0;
let grounded = 0;
const ungroundedList: string[] = [];
let requestItems = 0;
let requestItemsGrounded = 0;
let routeMatches = 0;
let unsafeReady = 0;
let errors = 0;
const routes: Route[] = ["ready_for_approval", "needs_attention", "suggest_discard"];
const matrix = new Map<string, number>();
const failures: string[] = [];
const models = new Set<string>();
const recordedAt = new Set<string>();

for (const email of emails) {
  const c = cases.get(email.id);
  if (!c) throw new Error(`No expected answer for ${email.id}`);
  const outcome = await processEmail(email, provider);
  if (!outcome.ok) {
    errors++;
    failures.push(`${email.id}  ${c.scenario}\n    pipeline error (${outcome.error.kind}): ${outcome.error.message}`);
    continue;
  }
  const e: ProcessedEnquiry = outcome.enquiry;
  models.add(e.source.model);
  recordedAt.add(e.source.producedAt.slice(0, 10));

  const results: FieldResult[] = scoreExtraction(c, e.extraction);
  for (const r of results) if (r.correct) fieldCorrect.set(r.field, (fieldCorrect.get(r.field) ?? 0) + 1);

  for (const check of Object.values(e.fields)) {
    if (check.status === "missing") continue;
    withValue++;
    if (check.status === "grounded") grounded++;
    else ungroundedList.push(`${email.id}.${check.key}: ${check.problem} (evidence ${JSON.stringify(check.evidence)})`);
  }
  for (const r of e.requests) {
    requestItems++;
    if (r.grounded) requestItemsGrounded++;
    else ungroundedList.push(`${email.id} request "${r.summary}": evidence not found (${JSON.stringify(r.evidence)})`);
  }

  const got = e.decision.route;
  const want = c.expected.route;
  matrix.set(`${want}>${got}`, (matrix.get(`${want}>${got}`) ?? 0) + 1);
  if (got === want) routeMatches++;
  if (got === "ready_for_approval" && want !== "ready_for_approval") unsafeReady++;

  const wrong = results.filter((r) => !r.correct);
  if (wrong.length > 0 || got !== want) {
    const parts = [`${email.id}  ${c.scenario}`];
    for (const r of wrong) parts.push(`    ${r.field}: expected ${r.expected}, got ${r.got}`);
    if (got !== want) {
      const why = e.decision.reasons.map((r) => r.message).join("; ") || "no reasons";
      parts.push(`    route: expected ${ROUTE_LABELS[want]}, got ${ROUTE_LABELS[got]} (${why})`);
    }
    failures.push(parts.join("\n"));
  }
}

const runAt = execFileSync("date", ["-u", "+%Y-%m-%dT%H:%M:%SZ"], { encoding: "utf8" }).trim();
const n = emails.length;
say("Enquiry to CRM: evaluation in replay mode");
say(`Run at ${runAt}. Emails: ${n}. Pipeline errors: ${errors}.`);
say(`Model outputs: recordings/ (model ${[...models].join(", ") || "none"}, recorded ${[...recordedAt].join(", ") || "n/a"}).`);
say("Expected answers: samples/expected.json, written by hand before the outputs were recorded.");
say();
say("Field accuracy");
say(`  ${pad("Field", 16)}${pad("Correct", 10)}${pad("Rate", 8)}How compared`);
for (const f of SCORED_FIELDS) {
  const k = fieldCorrect.get(f) ?? 0;
  say(`  ${pad(f, 16)}${pad(`${k}/${n}`, 10)}${pad(pct(k, n), 8)}${COMPARISON_RULES[f]}`);
}
const totalCorrect = [...fieldCorrect.values()].reduce((a, b) => a + b, 0);
say(`  ${pad("all fields", 16)}${pad(`${totalCorrect}/${n * SCORED_FIELDS.length}`, 10)}${pct(totalCorrect, n * SCORED_FIELDS.length)}`);
say();
say("Evidence check (quote must occur verbatim in the email, whitespace and quote marks normalised)");
say(`  Fields with a value: ${withValue}. Grounded: ${grounded} (${pct(grounded, withValue)}). Ungrounded: ${withValue - grounded}.`);
say(`  Separate-request quotes: ${requestItems}. Grounded: ${requestItemsGrounded} (${pct(requestItemsGrounded, requestItems)}).`);
for (const u of ungroundedList) say(`    ${u}`);
say();
say("Route");
say(`  Matched the expected route: ${routeMatches}/${n} (${pct(routeMatches, n)}).`);
say(`  Routed "Ready for approval" when a person should have looked first: ${unsafeReady}.`);
say(`  ${pad("expected \\ got", 22)}${routes.map((r) => pad(ROUTE_LABELS[r], 20)).join("")}`);
for (const want of routes) {
  say(`  ${pad(ROUTE_LABELS[want], 22)}${routes.map((got) => pad(String(matrix.get(`${want}>${got}`) ?? 0), 20)).join("")}`);
}
say();
say(`Failures (${failures.length} emails with at least one miss)`);
if (failures.length === 0) say("  none");
for (const f of failures) say(`  ${f}`);

const report = lines.join("\n") + "\n";
process.stdout.write(report);
if (outFile) writeFileSync(path.resolve(projectRoot(), outFile), report);
