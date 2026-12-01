import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceSpans, segmentText } from "../lib/highlight.ts";

const text = "From: Dana Whitlock <dana@fernway.example>\n\nBudget is about £350.";

test("each found quote becomes a span; a quote that is not in the text is skipped", () => {
  const spans = evidenceSpans(text, [
    { key: "contact_name", label: "Contact name", evidence: "Dana Whitlock" },
    { key: "budget", label: "Budget", evidence: "about £350" },
    { key: "phone", label: "Phone", evidence: "0113 496 0000" },
    { key: "company", label: "Company", evidence: null },
  ]);
  assert.deepEqual(spans.map((s) => [s.key, text.slice(s.start, s.end)]), [
    ["contact_name", "Dana Whitlock"],
    ["budget", "about £350"],
  ]);
});

test("segments put the text back together exactly", () => {
  const spans = evidenceSpans(text, [{ key: "budget", label: "Budget", evidence: "about £350" }]);
  const segments = segmentText(text, spans);
  assert.equal(segments.map((s) => s.text).join(""), text);
  const marked = segments.filter((s) => s.keys.length > 0);
  assert.deepEqual(marked.map((s) => s.text), ["about £350"]);
  assert.deepEqual(marked[0].startsHere, [{ key: "budget", label: "Budget" }]);
});

test("overlapping quotes are both shown on the shared part", () => {
  const spans = evidenceSpans(text, [
    { key: "contact_name", label: "Contact name", evidence: "Dana Whitlock" },
    { key: "email", label: "Email", evidence: "Dana Whitlock <dana@fernway.example>" },
  ]);
  const segments = segmentText(text, spans);
  assert.equal(segments.map((s) => s.text).join(""), text);
  const shared = segments.find((s) => s.text === "Dana Whitlock")!;
  assert.deepEqual(shared.keys.sort(), ["contact_name", "email"]);
  assert.equal(shared.startsHere.length, 2);
});

test("text with no evidence is one plain segment", () => {
  assert.deepEqual(segmentText("hello", []), [{ start: 0, text: "hello", keys: [], startsHere: [] }]);
});

test("an extra cut splits the text at the header/body boundary without changing it", () => {
  const segments = segmentText("abcdef", [], [3]);
  assert.deepEqual(segments.map((s) => [s.start, s.text]), [[0, "abc"], [3, "def"]]);
});
