import { test } from "node:test";
import assert from "node:assert/strict";
import { checkVolume, checkWeight, findWeightFigures, parseAmount } from "../lib/freight/units.ts";

// Written before lib/freight/units.ts was implemented (test first).
// The model proposes kg and CBM; code works them out again from the quoted
// figure and only trusts the model's number when the two agree.

test("amounts: thousands commas, decimal commas and plain decimals", () => {
  assert.equal(parseAmount("18,500"), 18500);
  assert.equal(parseAmount("1,350"), 1350);
  assert.equal(parseAmount("1,5"), 1.5);
  assert.equal(parseAmount("0.288"), 0.288);
  assert.equal(parseAmount("9.5"), 9.5);
  assert.equal(parseAmount("86"), 86);
});

test("amounts: a dot followed by three digits could be a thousands separator, so it is not read", () => {
  assert.equal(parseAmount("1.850"), null);
  assert.equal(parseAmount("12.500"), null);
});

test("a weight in kg that matches the model's kg is verified", () => {
  const c = checkWeight("86 kg", 86, null);
  assert.equal(c.status, "verified");
  assert.equal(c.computed, 86);
});

test("pounds are converted with 0.45359237 kg per lb", () => {
  const c = checkWeight("1,350 lbs", 612.3, null);
  assert.equal(c.status, "verified");
  assert.ok(Math.abs((c.computed ?? 0) - 612.35) < 0.01);
  assert.match(c.working ?? "", /0\.45359237/);
});

test("pounds passed off as kilograms are a mismatch, not trusted", () => {
  const c = checkWeight("1,350 lbs", 1350, null);
  assert.equal(c.status, "mismatch");
  assert.equal(c.issue, "mismatch");
});

test("tonnes are 1000 kg", () => {
  assert.equal(checkWeight("2.4 t", 2400, null).status, "verified");
  assert.equal(checkWeight("18,500 KGS", 18500, null).status, "verified");
  assert.equal(checkWeight("215kgs", 215, null).status, "verified");
});

test("'tons' can mean metric, short or long tons, so it cannot be verified", () => {
  const c = checkWeight("approx. 12 tons", 12000, null);
  assert.equal(c.status, "unverifiable");
  assert.equal(c.issue, "unit_ambiguous");
});

test("a weight with no unit cannot be verified", () => {
  const c = checkWeight("weight 640", 640, null);
  assert.equal(c.status, "unverifiable");
  assert.equal(c.issue, "unit_missing");
});

test("an ambiguous number format cannot be verified", () => {
  assert.equal(checkWeight("1.850 kg", 1850, null).issue, "number_ambiguous");
});

test("a weight per package is multiplied by the number of packages", () => {
  const c = checkWeight("350 kg each", 1400, 4);
  assert.equal(c.status, "verified");
  assert.equal(c.computed, 1400);
  assert.match(c.working ?? "", /× 4/);
  assert.equal(checkWeight("Each carton 45x35x30cm, 9.5kg", 209, 22).status, "verified");
});

test("a weight per package with no package count cannot be verified", () => {
  const c = checkWeight("350 kg each", 1400, null);
  assert.equal(c.status, "unverifiable");
  assert.equal(c.issue, "count_unknown");
});

test("two figures for the same weight must agree", () => {
  assert.equal(checkWeight("154 lbs (70 kg)", 70, null).status, "verified");
  assert.equal(checkWeight("154 lbs (90 kg)", 90, null).status, "mismatch");
});

test("no weight and no kg is missing; kg without a quoted weight is not trusted", () => {
  assert.equal(checkWeight(null, null, null).status, "missing");
  const c = checkWeight(null, 100, null);
  assert.equal(c.status, "unverifiable");
  assert.equal(c.issue, "no_quote");
});

test("when the model gives no kg but the quote is clear, code works it out", () => {
  const c = checkWeight("86 kg", null, null);
  assert.equal(c.status, "computed");
  assert.equal(c.computed, 86);
});

test("dimensions in cm with a package count give CBM", () => {
  const c = checkVolume("2 pallets 120x80x150 cm", 2.88, 2);
  assert.equal(c.status, "verified");
  assert.ok(Math.abs((c.computed ?? 0) - 2.88) < 0.0001);
});

test("dimensions with no unit cannot be converted", () => {
  const c = checkVolume("2 pallets 120x80x150", 2.88, 2);
  assert.equal(c.status, "unverifiable");
  assert.equal(c.issue, "unit_missing");
});

test("inches are converted with 0.0254 m per inch", () => {
  const c = checkVolume("2 pallets 48x40x50 in", 3.146, 2);
  assert.equal(c.status, "verified");
  assert.ok(Math.abs((c.computed ?? 0) - 3.1463) < 0.001);
  assert.equal(checkVolume("24 x 20 x 18 inches each", 0.425, 3).status, "verified");
});

test("a volume given in CBM or m³ is taken as it is", () => {
  assert.equal(checkVolume("5.6 cbm", 5.6, 8).status, "verified");
  assert.equal(checkVolume("62 CBM", 62, null).status, "verified");
  assert.equal(checkVolume("14 m³", 14, null).status, "verified");
  assert.equal(checkVolume("124 cu ft", 3.511, null).status, "verified");
});

test("dimensions of one package are multiplied by the number of packages", () => {
  assert.equal(checkVolume("60 x 40 x 40 cm each", 0.288, 3).status, "verified");
  assert.equal(checkVolume("60 x 40 x 40 cm each", 0.096, 3).status, "mismatch");
  assert.equal(checkVolume("4 cartons, each 50*40*35cm", 0.28, 4).status, "verified");
  assert.equal(checkVolume("120 x 80 x 160 cm", 1.536, 1).status, "verified");
});

test("dimensions per package with no package count cannot be verified", () => {
  const c = checkVolume("120 x 80 x 110 cm per pallet", 4.224, null);
  assert.equal(c.status, "unverifiable");
  assert.equal(c.issue, "count_unknown");
});

test("several groups of dimensions are added up", () => {
  const c = checkVolume("1 crate 200x100x120 cm + 3 cartons 60x40x40 cm", 2.688, 4);
  assert.equal(c.status, "verified");
});

test("a volume with no figure the code can read is not trusted", () => {
  const c = checkVolume("1x40'HC", 67, null);
  assert.equal(c.status, "unverifiable");
});

test("weight figures in an email are found, with per-package and net figures marked", () => {
  const text = "Sorry, the total gross weight is 1,850 kg, not 1,580 kg.\n> 4 pallets, 350 kg each\n> net weight 900 kg";
  const figures = findWeightFigures(text);
  const byText = new Map(figures.map((f) => [f.text, f]));
  assert.equal(byText.get("1,850 kg")?.kg, 1850);
  assert.equal(byText.get("1,580 kg")?.kg, 1580);
  assert.equal(byText.get("350 kg")?.perPackage, true);
  assert.equal(byText.get("900 kg")?.label, "net");
  assert.equal(byText.get("1,850 kg")?.perPackage, false);
});

test("'each' after a set of dimensions belongs to the dimensions, not to the weight that follows", () => {
  const dimsEach = findWeightFigures("Pallets are 120 x 100 x 110 cm each, 2,100 kg in total.");
  assert.equal(dimsEach[0].perPackage, false);
  const dimsEachTotal = findWeightFigures("4 pallets of cork stoppers, 120x80x180 cm each, 1,120 kg total, from our factory");
  assert.equal(dimsEachTotal[0].perPackage, false);
  const eachCarton = findWeightFigures("Each carton 45x35x30cm, 9.5kg");
  assert.equal(eachCarton[0].perPackage, true);
  const perPallet = findWeightFigures("Weight per pallet: 420 kg");
  assert.equal(perPallet[0].perPackage, true);
  assert.equal(checkWeight("120 x 100 x 110 cm each, 2,100 kg in total", 2100, 6).status, "verified");
});
