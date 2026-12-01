import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadSampleEmails, parseEmail } from "../lib/emails.ts";
import { analyse, processEmail } from "../lib/pipeline.ts";
import { ReplayProvider, recordingsDir } from "../lib/providers/replay.ts";
import { locateQuote } from "../lib/grounding.ts";
import { scratchDir } from "./helpers.ts";

test("all 24 sample emails parse with a received date", () => {
  const emails = loadSampleEmails();
  assert.equal(emails.length, 24);
  for (const e of emails) assert.match(e.receivedDate, /^2026-11-\d{2}$/, e.id);
});

test("an email without a blank line after the headers is rejected", () => {
  assert.throws(() => parseEmail("x", "From: a\nTo: b\nSubject: c\nDate: Mon, 23 Nov 2026 09:00:00 +0000"));
});

test("every sample email has a recording that replays through the pipeline", async () => {
  const provider = new ReplayProvider();
  for (const email of loadSampleEmails()) {
    const outcome = await processEmail(email, provider);
    assert.equal(outcome.ok, true, `${email.id}: ${outcome.ok ? "" : outcome.error.message}`);
    if (outcome.ok) {
      assert.equal(outcome.enquiry.source.mode, "replay");
      assert.ok(outcome.enquiry.source.model.length > 0);
    }
  }
});

test("a recording made with a different prompt is refused as stale, not shown", async () => {
  const dir = scratchDir("stale-recordings");
  cpSync(path.join(recordingsDir(), "e01.json"), path.join(dir, "e01.json"));
  const rec = JSON.parse(readFileSync(path.join(dir, "e01.json"), "utf8"));
  rec.fingerprint.prompt_sha256 = "0".repeat(64);
  writeFileSync(path.join(dir, "e01.json"), JSON.stringify(rec));
  const email = loadSampleEmails().find((e) => e.id === "e01")!;
  const outcome = await processEmail(email, new ReplayProvider(dir));
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.error.kind, "recording_stale");
});

test("a missing recording is reported as an error", async () => {
  const dir = scratchDir("empty-recordings");
  const email = loadSampleEmails()[0];
  const outcome = await processEmail(email, new ReplayProvider(dir));
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.error.kind, "recording_missing");
});

test("an edited email no longer matches its recording", async () => {
  const dir = scratchDir("edited-email");
  cpSync(path.join(recordingsDir(), "e01.json"), path.join(dir, "e01.json"));
  const original = loadSampleEmails().find((e) => e.id === "e01")!;
  const edited = parseEmail("e01", original.raw.replace("£350", "£3500"));
  const outcome = await processEmail(edited, new ReplayProvider(dir));
  assert.equal(outcome.ok, false);
});

test("processing every email writes nothing to the CRM store", async () => {
  const dir = scratchDir("no-writes");
  process.env.DEMO_DATA_DIR = dir;
  try {
    const provider = new ReplayProvider();
    for (const email of loadSampleEmails()) await processEmail(email, provider);
    assert.equal(existsSync(path.join(dir, "store.json")), false);
  } finally {
    delete process.env.DEMO_DATA_DIR;
  }
});

test("analyse marks a field ungrounded when its quote was invented", () => {
  const email = loadSampleEmails().find((e) => e.id === "e01")!;
  const rec = JSON.parse(readFileSync(path.join(recordingsDir(), "e01.json"), "utf8"));
  rec.output.budget = { value: "350 GBP", evidence: "budget of roughly £350" };
  const result = analyse(email, rec.output);
  assert.equal(result.fields.budget.status, "ungrounded");
  assert.equal(result.decision.route, "needs_attention");
});

test("locateQuote maps a normalised match back to the original text", () => {
  const text = "Line one\n> quoted £180\n> including VAT.\nEnd";
  const at = locateQuote("quoted £180 including VAT", text)!;
  assert.ok(at);
  assert.equal(text.slice(at.start, at.end), "quoted £180\n> including VAT");
  assert.equal(locateQuote("not there", text), null);
});
