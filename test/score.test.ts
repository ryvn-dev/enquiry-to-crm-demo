import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { keywordsPresent, scoreExtraction, type ExpectedCase } from "../lib/eval/score.ts";
import { recordingsDir } from "../lib/providers/replay.ts";
import type { Extraction } from "../lib/extraction/schema.ts";

const base: Extraction = JSON.parse(readFileSync(path.join(recordingsDir(), "e01.json"), "utf8")).output;

function expectedFor(x: Extraction, overrides: Partial<ExpectedCase["expected"]> = {}): ExpectedCase {
  return {
    id: "t",
    scenario: "test",
    expected: {
      contact_name: x.contact_name.value,
      company: x.company.value,
      email: x.email.value,
      phone: x.phone.value,
      request_keywords: [],
      requested_date: x.requested_date.value,
      budget: x.budget.value,
      urgency: x.urgency.value,
      language: x.language.value,
      enquiry_type: x.enquiry_type.value,
      request_count: x.separate_requests.length,
      route: "ready_for_approval",
      ...overrides,
    },
  };
}

function wrong(c: ExpectedCase, x: Extraction): string[] {
  return scoreExtraction(c, x).filter((r) => !r.correct).map((r) => r.field);
}

test("an extraction scored against its own values gets every field right", () => {
  assert.deepEqual(wrong(expectedFor(base), base), []);
});

test("phone numbers match on the last 9 digits, whatever the formatting", () => {
  const x = { ...base, phone: { value: "0113 496 0571", evidence: "x" } };
  assert.deepEqual(wrong(expectedFor(base, { phone: "+44 113 496 0571" }), x), []);
  const other = { ...base, phone: { value: "0113 496 0572", evidence: "x" } };
  assert.deepEqual(wrong(expectedFor(base, { phone: "+44 113 496 0571" }), other), ["phone"]);
});

test("budget ignores spaces and thousands separators but not the amount", () => {
  const x = { ...base, budget: { value: "1,200 GBP", evidence: "x" } };
  assert.deepEqual(wrong(expectedFor(base, { budget: "1200GBP" }), x), []);
  assert.deepEqual(wrong(expectedFor(base, { budget: "1300 GBP" }), x), ["budget"]);
});

test("a null where a value was expected is wrong, and the other way round", () => {
  const x = { ...base, company: { value: null, evidence: null } };
  assert.deepEqual(wrong(expectedFor(base), x), ["company"]);
  assert.deepEqual(wrong(expectedFor(base, { company: null }), base), ["company"]);
});

test("an expected list means any of these answers is accepted", () => {
  assert.deepEqual(wrong(expectedFor(base, { requested_date: ["2026-12-10", base.requested_date.value] }), base), []);
});

test("language compares the primary tag unless the expected answer names a region or script", () => {
  const x = { ...base, language: { value: "zh-Hant", evidence: "x" } };
  assert.deepEqual(wrong(expectedFor(base, { language: "zh" }), x), []);
  assert.deepEqual(wrong(expectedFor(base, { language: "zh-Hans" }), x), ["language"]);
});

test("request keywords: every group must match, | separates alternatives", () => {
  assert.equal(keywordsPresent(["banner", "eyelet|grommet"], "Two PVC banners with grommets"), true);
  assert.equal(keywordsPresent(["banner", "eyelet|grommet"], "Two PVC banners"), false);
  assert.equal(keywordsPresent(["banner"], null), false);
});

test("request count compares the number of separate requests", () => {
  assert.deepEqual(wrong(expectedFor(base, { request_count: base.separate_requests.length + 1 }), base), ["request_count"]);
});
