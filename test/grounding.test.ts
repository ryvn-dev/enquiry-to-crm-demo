import { test } from "node:test";
import assert from "node:assert/strict";
import { checkField, quoteOccursIn, normaliseForMatch } from "../lib/grounding.ts";

const EMAIL = `From: Dana Whitlock <dana.whitlock@fernway-gardens.example>
Subject: Quote

We need them by 11 December 2026 for our
Christmas weekend. Our budget is about £350 for both.

Tel: 0113 496 0571

On Thu, 26 Nov 2026 at 16:05, Ellie Grant wrote:
> Four vehicle magnets come to £180
> including VAT.

我們是嵐山茶舍，想訂製 2,000 張圓形貼紙`;

test("an exact quote is found", () => {
  assert.equal(quoteOccursIn("Our budget is about £350 for both.", EMAIL), true);
});

test("a quote that crosses a line break is found when whitespace differs", () => {
  assert.equal(quoteOccursIn("by 11 December 2026 for our Christmas weekend", EMAIL), true);
});

test("curly quotes and apostrophes match straight ones", () => {
  const text = "We'd like a quote";
  assert.equal(quoteOccursIn("We’d like a quote", text), true);
});

test("quote markers at the start of quoted lines are ignored", () => {
  assert.equal(quoteOccursIn("come to £180 including VAT", EMAIL), true);
});

test("matching is case sensitive: changed case is not verbatim", () => {
  assert.equal(quoteOccursIn("our budget is about £350", EMAIL), false);
});

test("a paraphrase is not found", () => {
  assert.equal(quoteOccursIn("The budget is roughly £350", EMAIL), false);
});

test("Chinese text is matched verbatim", () => {
  assert.equal(quoteOccursIn("我們是嵐山茶舍", EMAIL), true);
  assert.equal(quoteOccursIn("我们是岚山茶舍", EMAIL), false);
});

test("an empty or whitespace quote never counts as found", () => {
  assert.equal(quoteOccursIn("", EMAIL), false);
  assert.equal(quoteOccursIn("   ", EMAIL), false);
});

test("normalisation collapses whitespace and unifies dashes", () => {
  assert.equal(normaliseForMatch("a \n\t b – c"), "a b - c");
});

test("a field with no value is missing, whatever the evidence", () => {
  const r = checkField("company", null, null, EMAIL);
  assert.equal(r.status, "missing");
});

test("a value with found evidence is grounded", () => {
  const r = checkField("budget", "350 GBP", "Our budget is about £350 for both.", EMAIL);
  assert.equal(r.status, "grounded");
  assert.equal(r.problem, undefined);
});

test("a value without evidence is ungrounded", () => {
  const r = checkField("budget", "350 GBP", null, EMAIL);
  assert.equal(r.status, "ungrounded");
  assert.match(r.problem ?? "", /no evidence/i);
});

test("a value whose evidence is not in the email is ungrounded", () => {
  const r = checkField("budget", "350 GBP", "budget of £350", EMAIL);
  assert.equal(r.status, "ungrounded");
  assert.match(r.problem ?? "", /not found/i);
});

test("an email value must appear inside its evidence", () => {
  const ok = checkField("email", "dana.whitlock@fernway-gardens.example", "<dana.whitlock@fernway-gardens.example>", EMAIL);
  assert.equal(ok.status, "grounded");
  const bad = checkField("email", "dana@fernway-gardens.example", "<dana.whitlock@fernway-gardens.example>", EMAIL);
  assert.equal(bad.status, "ungrounded");
  assert.match(bad.problem ?? "", /value does not appear/i);
});

test("a phone value must have the same digits as its evidence", () => {
  const ok = checkField("phone", "0113 496 0571", "Tel: 0113 496 0571", EMAIL);
  assert.equal(ok.status, "grounded");
  const bad = checkField("phone", "0113 496 0599", "Tel: 0113 496 0571", EMAIL);
  assert.equal(bad.status, "ungrounded");
});
