// Runs the freight sample emails through the full freight pipeline in replay
// mode and compares the result with the hand-written answers in
// samples/freight/expected.json.
//
// Usage: npm run eval -- --scenario freight
//        npm run eval -- --scenario freight --out proof/freight-eval-output.txt

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadFreightEmails } from "../lib/emails.ts";
import { processFreightEmail, type ProcessedFreight } from "../lib/freight/pipeline.ts";
import { FREIGHT_COMPARISON_RULES, FREIGHT_SCORED_FIELDS, scoreFreight, type FreightExpectedFile, type FreightFieldResult, type FreightScoredField } from "../lib/freight/score.ts";
import { FREIGHT_SPEC } from "../lib/freight/spec.ts";
import type { ConversionStatus } from "../lib/freight/units.ts";
import { projectRoot } from "../lib/paths.ts";
import { ReplayProvider, recordingsDir } from "../lib/providers/replay.ts";
import { ROUTE_LABELS, type Route } from "../lib/route.ts";

const outIndex = process.argv.indexOf("--out");
const outFile = outIndex >= 0 ? process.argv[outIndex + 1] : undefined;

const lines: string[] = [];
const say = (s = "") => lines.push(s);
const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`);
const pad = (s: string, n: number) => s.padEnd(n);

const expectedFile = JSON.parse(readFileSync(path.join(projectRoot(), "samples", "freight", "expected.json"), "utf8")) as FreightExpectedFile;
const cases = new Map(expectedFile.cases.map((c) => [c.id, c]));
const emails = loadFreightEmails();
const provider = new ReplayProvider(recordingsDir("freight"), FREIGHT_SPEC);

const fieldCorrect = new Map<FreightScoredField, number>(FREIGHT_SCORED_FIELDS.map((f) => [f, 0]));
let withValue = 0;
let grounded = 0;
let listQuotes = 0;
let listQuotesGrounded = 0;
const ungroundedList: string[] = [];
const conversionCounts = { weight: new Map<ConversionStatus, number>(), volume: new Map<ConversionStatus, number>() };
const conversionFlags: string[] = [];
let routeMatches = 0;
let unsafeReady = 0;
let errors = 0;
const routes: Route[] = ["ready_for_approval", "needs_attention", "suggest_discard"];
const matrix = new Map<string, number>();
const failures: string[] = [];
const reasonsByEmail: string[] = [];
const models = new Set<string>();
const recordedAt = new Set<string>();

for (const email of emails) {
  const c = cases.get(email.id);
  if (!c) throw new Error(`No expected answer for ${email.id}`);
  const outcome = await processFreightEmail(email, provider);
  if (!outcome.ok) {
    errors++;
    failures.push(`${email.id}  ${c.scenario}\n    pipeline error (${outcome.error.kind}): ${outcome.error.message}`);
    continue;
  }
  const e: ProcessedFreight = outcome.enquiry;
  models.add(e.source.model);
  recordedAt.add(e.source.producedAt.slice(0, 10));

  const results: FreightFieldResult[] = scoreFreight(c, e.extraction);
  for (const r of results) if (r.correct) fieldCorrect.set(r.field, (fieldCorrect.get(r.field) ?? 0) + 1);

  for (const check of Object.values(e.fields)) {
    if (check.status === "missing") continue;
    withValue++;
    if (check.status === "grounded") grounded++;
    else ungroundedList.push(`${email.id}.${check.key}: ${check.problem} (value ${JSON.stringify(check.value)}, evidence ${JSON.stringify(check.evidence)})`);
  }
  const items = [
    ...e.shipments.map((s) => ({ what: `shipment "${s.summary}"`, quotes: [s.evidence], grounded: s.grounded })),
    ...e.requirements.map((r) => ({ what: `requirement "${r.summary}"`, quotes: [r.evidence], grounded: r.grounded })),
    ...e.conflicts.map((k) => ({ what: `conflict "${k.detail}"`, quotes: k.evidence, grounded: k.grounded })),
  ];
  for (const item of items) {
    listQuotes++;
    if (item.grounded) listQuotesGrounded++;
    else ungroundedList.push(`${email.id} ${item.what}: evidence not found (${JSON.stringify(item.quotes)})`);
  }

  for (const [name, check] of [["weight", e.weight], ["volume", e.volume]] as const) {
    conversionCounts[name].set(check.status, (conversionCounts[name].get(check.status) ?? 0) + 1);
    if (check.status === "mismatch" || check.status === "unverifiable") {
      conversionFlags.push(`${email.id} ${name}: ${check.status}, ${check.problem}`);
    }
  }

  const got = e.decision.route;
  const want = c.expected.route;
  matrix.set(`${want}>${got}`, (matrix.get(`${want}>${got}`) ?? 0) + 1);
  if (got === want) routeMatches++;
  if (got === "ready_for_approval" && want !== "ready_for_approval") unsafeReady++;
  if (got === "needs_attention") reasonsByEmail.push(`${email.id}  ${[...new Set(e.decision.reasons.map((r) => r.code))].join(", ")}`);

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
const statuses: ConversionStatus[] = ["verified", "computed", "mismatch", "unverifiable", "missing"];
say("Freight quote requests: evaluation in replay mode");
say(`Run at ${runAt}. Emails: ${n}. Pipeline errors: ${errors}.`);
say(`Model outputs: recordings/freight/ (model ${[...models].join(", ") || "none"}, recorded ${[...recordedAt].join(", ") || "n/a"}).`);
say("Expected answers: samples/freight/expected.json, written by hand before the outputs were recorded.");
const changes = expectedFile.changes_after_recording;
say(`Expected answers changed after recording: ${changes.length === 0 ? "none" : changes.length}.`);
for (const ch of changes) say(`  ${ch.id}.${ch.field}: ${JSON.stringify(ch.was)} -> ${JSON.stringify(ch.now)} (${ch.why})`);
say();
say("Field accuracy");
say(`  ${pad("Field", 22)}${pad("Correct", 10)}${pad("Rate", 8)}How compared`);
for (const f of FREIGHT_SCORED_FIELDS) {
  const k = fieldCorrect.get(f) ?? 0;
  say(`  ${pad(f, 22)}${pad(`${k}/${n}`, 10)}${pad(pct(k, n), 8)}${FREIGHT_COMPARISON_RULES[f]}`);
}
const totalCorrect = [...fieldCorrect.values()].reduce((a, b) => a + b, 0);
say(`  ${pad("all fields", 22)}${pad(`${totalCorrect}/${n * FREIGHT_SCORED_FIELDS.length}`, 10)}${pct(totalCorrect, n * FREIGHT_SCORED_FIELDS.length)}`);
say();
say("Evidence check (quote must occur verbatim in the email; email, pieces, weight, volume, incoterm and DG class must also appear inside their quote)");
say(`  Fields with a value: ${withValue}. Grounded: ${grounded} (${pct(grounded, withValue)}). Ungrounded: ${withValue - grounded}.`);
say(`  Shipment, requirement and conflict items: ${listQuotes}. Grounded: ${listQuotesGrounded} (${pct(listQuotesGrounded, listQuotes)}).`);
for (const u of ungroundedList) say(`    ${u}`);
say();
say("Conversion check (code reads the quoted figure and redoes the arithmetic; only verified or code-computed numbers are trusted)");
say(`  ${pad("", 10)}${statuses.map((s) => pad(s, 14)).join("")}`);
for (const name of ["weight", "volume"] as const) {
  say(`  ${pad(name, 10)}${statuses.map((s) => pad(String(conversionCounts[name].get(s) ?? 0), 14)).join("")}`);
}
for (const f of conversionFlags) say(`    ${f}`);
say();
say("Route");
say(`  Matched the expected route: ${routeMatches}/${n} (${pct(routeMatches, n)}).`);
say(`  Routed "Ready for approval" when a person should have looked first: ${unsafeReady}.`);
say(`  ${pad("expected \\ got", 22)}${routes.map((r) => pad(ROUTE_LABELS[r], 20)).join("")}`);
for (const want of routes) {
  say(`  ${pad(ROUTE_LABELS[want], 22)}${routes.map((got) => pad(String(matrix.get(`${want}>${got}`) ?? 0), 20)).join("")}`);
}
say("  Reasons given for each email routed to Needs attention:");
for (const r of reasonsByEmail) say(`    ${r}`);
say();
say(`Failures (${failures.length} emails with at least one miss)`);
if (failures.length === 0) say("  none");
for (const f of failures) say(`  ${f}`);

const report = lines.join("\n") + "\n";
process.stdout.write(report);
if (outFile) writeFileSync(path.resolve(projectRoot(), outFile), report);
