import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadFreightEmails, loadSampleEmails, parseEmail } from "../lib/emails.ts";
import { processFreightEmail } from "../lib/freight/pipeline.ts";
import { FREIGHT_SPEC } from "../lib/freight/spec.ts";
import type { FreightExpectedFile } from "../lib/freight/score.ts";
import { processEmail } from "../lib/pipeline.ts";
import { ReplayProvider, recordingsDir, recordingsSummary } from "../lib/providers/replay.ts";
import { scratchDir } from "./helpers.ts";

const freightReplay = () => new ReplayProvider(recordingsDir("freight"), FREIGHT_SPEC);

test("all 24 freight sample emails parse with a received date and have an expected answer", () => {
  const emails = loadFreightEmails();
  assert.equal(emails.length, 24);
  for (const e of emails) assert.match(e.receivedDate, /^2026-11-\d{2}$/, e.id);
  const expected = JSON.parse(readFileSync(path.join(process.cwd(), "samples", "freight", "expected.json"), "utf8")) as FreightExpectedFile;
  assert.deepEqual(expected.cases.map((c) => c.id).sort(), emails.map((e) => e.id).sort());
});

test("the freight samples cover at least 6 needs-attention and 3 discard cases", () => {
  const expected = JSON.parse(readFileSync(path.join(process.cwd(), "samples", "freight", "expected.json"), "utf8")) as FreightExpectedFile;
  const count = (route: string) => expected.cases.filter((c) => c.expected.route === route).length;
  assert.ok(count("needs_attention") >= 6);
  assert.ok(count("suggest_discard") >= 3);
});

test("every freight email has a recording that replays through the freight pipeline", async () => {
  const provider = freightReplay();
  for (const email of loadFreightEmails()) {
    const outcome = await processFreightEmail(email, provider);
    assert.equal(outcome.ok, true, `${email.id}: ${outcome.ok ? "" : outcome.error.message}`);
  }
});

test("the two scenarios keep their recordings apart", async () => {
  const freightEmail = loadFreightEmails()[0];
  const general = await processEmail(freightEmail, new ReplayProvider());
  assert.equal(general.ok, false);
  const generalEmail = loadSampleEmails()[0];
  const freight = await processFreightEmail(generalEmail, freightReplay());
  assert.equal(freight.ok, false);
  assert.equal(recordingsSummary(recordingsDir()).count, 24);
  assert.equal(recordingsSummary(recordingsDir("freight")).count, 24);
});

test("a freight recording made with a different prompt is refused as stale", async () => {
  const dir = scratchDir("freight-stale");
  cpSync(path.join(recordingsDir("freight"), "f01.json"), path.join(dir, "f01.json"));
  const rec = JSON.parse(readFileSync(path.join(dir, "f01.json"), "utf8"));
  rec.fingerprint.prompt_sha256 = "0".repeat(64);
  writeFileSync(path.join(dir, "f01.json"), JSON.stringify(rec));
  const email = loadFreightEmails().find((e) => e.id === "f01")!;
  const outcome = await processFreightEmail(email, new ReplayProvider(dir, FREIGHT_SPEC));
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.error.kind, "recording_stale");
});

test("an edited freight email no longer matches its recording", async () => {
  const dir = scratchDir("freight-edited");
  cpSync(path.join(recordingsDir("freight"), "f01.json"), path.join(dir, "f01.json"));
  const original = loadFreightEmails().find((e) => e.id === "f01")!;
  const edited = parseEmail("f01", original.raw.replace("86 kg", "68 kg"));
  const outcome = await processFreightEmail(edited, new ReplayProvider(dir, FREIGHT_SPEC));
  assert.equal(outcome.ok, false);
});

test("a weight in 'tons' is not converted and the email is not ready", async () => {
  const email = loadFreightEmails().find((e) => e.id === "f17")!;
  const outcome = await processFreightEmail(email, freightReplay());
  assert.ok(outcome.ok);
  assert.equal(outcome.enquiry.weight.status, "unverifiable");
  assert.equal(outcome.enquiry.decision.route, "needs_attention");
  assert.ok(outcome.enquiry.decision.reasons.some((r) => r.code === "ambiguous_unit"));
});

test("a conversion in pounds and inches is verified by the code, not taken from the model", async () => {
  const email = loadFreightEmails().find((e) => e.id === "f03")!;
  const outcome = await processFreightEmail(email, freightReplay());
  assert.ok(outcome.ok);
  assert.equal(outcome.enquiry.weight.status, "verified");
  assert.ok(Math.abs((outcome.enquiry.weight.computed ?? 0) - 612.35) < 0.01);
  assert.match(outcome.enquiry.weight.working ?? "", /0\.45359237/);
  assert.equal(outcome.enquiry.volume.status, "verified");
});

test("processing every freight email writes nothing to either store", async () => {
  const dir = scratchDir("freight-no-writes");
  process.env.DEMO_DATA_DIR = dir;
  try {
    const provider = freightReplay();
    for (const email of loadFreightEmails()) await processFreightEmail(email, provider);
    assert.equal(existsSync(path.join(dir, "freight-store.json")), false);
    assert.equal(existsSync(path.join(dir, "store.json")), false);
  } finally {
    delete process.env.DEMO_DATA_DIR;
  }
});
