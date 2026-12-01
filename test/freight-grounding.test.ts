import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFreightField } from "../lib/freight/checks.ts";
import { checkFreightDate } from "../lib/freight/dates.ts";

// Written before lib/freight/checks.ts and lib/freight/dates.ts were
// implemented (test first). Every value must come with a quote that is in the
// email, and for some fields the value must also be readable in its quote.

const EMAIL = `From: Katrin Vollmer <k.vollmer@feldkamp-antriebe.example>
Subject: Air freight quote

Please quote air freight for 3 cartons, dims 60 x 40 x 40 cm each.
Gross weight 86 kg total. Incoterm: FCA Stuttgart.
Lithium batteries packed with equipment, UN3481, class 9.
Two pallets of samples will follow later.
Cargo ready 2 December 2026.`;

test("a value whose quote is in the email is grounded", () => {
  const c = checkFreightField("origin", "Stuttgart, Germany", "FCA Stuttgart", EMAIL);
  assert.equal(c.status, "grounded");
});

test("a value whose quote is not in the email is ungrounded", () => {
  const c = checkFreightField("origin", "Stuttgart", "pickup in Stuttgart", EMAIL);
  assert.equal(c.status, "ungrounded");
  assert.match(c.problem ?? "", /not found/);
});

test("a value with no quote is ungrounded; no value is missing", () => {
  assert.equal(checkFreightField("origin", "Stuttgart", null, EMAIL).status, "ungrounded");
  assert.equal(checkFreightField("origin", null, null, EMAIL).status, "missing");
});

test("the contact email must appear inside its quote", () => {
  assert.equal(checkFreightField("contact_email", "k.vollmer@feldkamp-antriebe.example", "<k.vollmer@feldkamp-antriebe.example>", EMAIL).status, "grounded");
  const bad = checkFreightField("contact_email", "katrin@feldkamp-antriebe.example", "<k.vollmer@feldkamp-antriebe.example>", EMAIL);
  assert.equal(bad.status, "ungrounded");
  assert.match(bad.problem ?? "", /does not appear/);
});

test("the piece count must be written in its quote, as digits or a word", () => {
  assert.equal(checkFreightField("pieces", "3", "3 cartons", EMAIL).status, "grounded");
  assert.equal(checkFreightField("pieces", "4", "3 cartons", EMAIL).status, "ungrounded");
  assert.equal(checkFreightField("pieces", "2", "Two pallets", EMAIL).status, "grounded");
  assert.equal(checkFreightField("pieces", "2.5", "3 cartons", EMAIL).status, "ungrounded");
});

test("a piece count written with a thousands separator is grounded", () => {
  const email = "Cargo: 1,240 CTNS flat-pack wardrobes";
  assert.equal(checkFreightField("pieces", "1240", "1,240 CTNS", email).status, "grounded");
  assert.equal(checkFreightField("pieces", "240", "1,240 CTNS", email).status, "ungrounded");
});

test("the weight and volume as written must appear inside their quotes", () => {
  assert.equal(checkFreightField("gross_weight", "86 kg", "Gross weight 86 kg total", EMAIL).status, "grounded");
  assert.equal(checkFreightField("gross_weight", "68 kg", "Gross weight 86 kg total", EMAIL).status, "ungrounded");
  assert.equal(checkFreightField("volume", "60 x 40 x 40 cm each", "dims 60 x 40 x 40 cm each", EMAIL).status, "grounded");
});

test("the incoterm must be written in its quote", () => {
  assert.equal(checkFreightField("incoterm", "FCA", "Incoterm: FCA Stuttgart", EMAIL).status, "grounded");
  assert.equal(checkFreightField("incoterm", "FOB", "Incoterm: FCA Stuttgart", EMAIL).status, "ungrounded");
});

test("every number in the DG class must be written in its quote", () => {
  assert.equal(checkFreightField("dg_class", "UN3481, Class 9", "UN3481, class 9", EMAIL).status, "grounded");
  assert.equal(checkFreightField("dg_class", "UN3480", "UN3481, class 9", EMAIL).status, "ungrounded");
});

test("a calendar date is checked against the date written in its quote", () => {
  assert.equal(checkFreightDate("2026-12-02", "Cargo ready 2 December 2026", "2026-11-23").ok, true);
  assert.equal(checkFreightDate("2026-12-14", "Cargo ready: 14 Dec", "2026-11-24").ok, true);
  assert.equal(checkFreightDate("2026-12-01", "Cargo will ready on Dec 1st.", "2026-11-26").ok, true);
  assert.equal(checkFreightDate("2026-12-04", "by Friday, December 4", "2026-11-30").ok, true);
  assert.equal(checkFreightDate("2026-12-14", "ready 14/12", "2026-11-24").ok, true);
  assert.equal(checkFreightDate("2026-12-02", "on 2026-12-02", "2026-11-24").ok, true);
});

test("a calendar date that differs from its quote is flagged", () => {
  const c = checkFreightDate("2026-12-15", "Cargo ready: 14 Dec", "2026-11-24");
  assert.equal(c.ok, false);
});

test("a missing year means the next such date after the email was received", () => {
  assert.equal(checkFreightDate("2027-01-05", "ready 5 January", "2026-11-30").ok, true);
  assert.equal(checkFreightDate("2026-01-05", "ready 5 January", "2026-11-30").ok, false);
});

test("a weekday that does not fit the date is flagged", () => {
  const c = checkFreightDate("2026-12-04", "by Monday, December 4", "2026-11-30");
  assert.equal(c.ok, false);
  assert.match(c.why ?? "", /Monday/);
});

test("a relative date turned into a calendar date is flagged", () => {
  const c = checkFreightDate("2026-12-01", "Ready next Tuesday.", "2026-11-27");
  assert.equal(c.ok, false);
});

test("words kept as written are accepted when they are in the quote", () => {
  assert.equal(checkFreightDate("ASAP", "ready to go ASAP", "2026-11-30").ok, true);
  assert.equal(checkFreightDate("next Tuesday", "Ready next Tuesday.", "2026-11-27").ok, true);
  assert.equal(checkFreightDate("Tuesday", "Ready next week", "2026-11-27").ok, false);
});

test("a numeric date that reads two ways is flagged, converted or not", () => {
  assert.equal(checkFreightDate("03/12", "Pick up date 03/12.", "2026-11-29").ok, false);
  assert.equal(checkFreightDate("2026-12-03", "Pick up date 03/12.", "2026-11-29").ok, false);
});

test("an impossible calendar date is flagged", () => {
  assert.equal(checkFreightDate("2026-02-30", "by 30 February 2026", "2026-11-23").ok, false);
});

test("no date is fine", () => {
  assert.equal(checkFreightDate(null, null, "2026-11-23").ok, true);
});
