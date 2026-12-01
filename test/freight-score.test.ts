import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FreightExtraction } from "../lib/freight/schema.ts";
import { scoreFreight, type FreightExpectedCase } from "../lib/freight/score.ts";

const recording = JSON.parse(readFileSync(path.join(process.cwd(), "recordings", "freight", "f01.json"), "utf8"));
const output = recording.output as FreightExtraction;
const expectedFile = JSON.parse(readFileSync(path.join(process.cwd(), "samples", "freight", "expected.json"), "utf8"));
const f01 = expectedFile.cases.find((c: FreightExpectedCase) => c.id === "f01") as FreightExpectedCase;

function wrong(c: FreightExpectedCase, x: FreightExtraction): string[] {
  return scoreFreight(c, x).filter((r) => !r.correct).map((r) => r.field);
}

test("numbers are compared with the same tolerance the code uses to verify conversions", () => {
  const x = structuredClone(output);
  x.gross_weight.kg = 86.4;
  x.volume.cbm = 0.29;
  assert.deepEqual(wrong(f01, x), []);
  x.gross_weight.kg = 88;
  x.volume.cbm = 0.31;
  assert.deepEqual(wrong(f01, x), ["gross_weight_kg", "volume_cbm"]);
});

test("a keyword field expected empty must be empty", () => {
  const x = structuredClone(output);
  x.dg_class = { value: "Class 9", evidence: "Not dangerous goods." };
  assert.deepEqual(wrong(f01, x), ["dg_class"]);
});

test("special requirements: required kinds must be listed and nothing outside the allowed set", () => {
  const c = structuredClone(f01);
  c.expected.special_requirements = { required: ["insurance"], allowed: ["other"] };
  const x = structuredClone(output);
  x.special_requirements = [];
  assert.ok(wrong(c, x).includes("special_requirements"));
  x.special_requirements = [{ kind: "insurance", detail: "x", evidence: "y" }, { kind: "other", detail: "x", evidence: "y" }];
  assert.ok(!wrong(c, x).includes("special_requirements"));
  x.special_requirements.push({ kind: "liftgate", detail: "x", evidence: "y" });
  assert.ok(wrong(c, x).includes("special_requirements"));
});

test("company names ignore a final full stop; a list accepts any listed answer", () => {
  const c = structuredClone(f01);
  c.expected.shipper_company = ["Feldkamp Antriebstechnik GmbH.", null];
  assert.ok(!wrong(c, output).includes("shipper_company"));
  const x = structuredClone(output);
  x.shipper_company = { value: null, evidence: null };
  assert.ok(!wrong(c, x).includes("shipper_company"));
});
