import { normaliseForMatch, quoteOccursIn, type FieldCheck } from "../grounding.ts";
import type { FreightFieldKey } from "./schema.ts";

// Evidence checks for the freight scenario. Every value needs a quote that is
// in the email (same matching as the general scenario). For the fields below
// the value must also be readable inside its own quote, so a quote that is
// real but about something else does not pass.

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
];
const PACKAGE_WORDS = String.raw`pallets?|cartons?|crates?|boxes|box|cases?|skids?|packages?|drums?|bags?|pieces?`;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pieceCountIn(n: number, quote: string): boolean {
  const withCommas = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  for (const written of new Set([String(n), withCommas])) {
    if (new RegExp(String.raw`(?<![\d.,])${written}(?![.,]?\d)`).test(quote)) return true;
  }
  const word = NUMBER_WORDS[n];
  if (word && new RegExp(String.raw`\b${word}\b`, "i").test(quote)) return true;
  return n === 1 && new RegExp(String.raw`\b(?:a|an|single)\s+(?:${PACKAGE_WORDS})\b`, "i").test(quote);
}

function digitRuns(s: string): string[] {
  return s.match(/\d+/g) ?? [];
}

function ungrounded(key: FreightFieldKey, value: string, evidence: string | null, problem: string): FieldCheck<FreightFieldKey> {
  return { key, value, evidence, status: "ungrounded", problem };
}

export function checkFreightField(key: FreightFieldKey, value: string | null, evidence: string | null, emailText: string): FieldCheck<FreightFieldKey> {
  if (value === null || value.trim() === "") return { key, value: null, evidence: null, status: "missing" };
  if (evidence === null || evidence.trim() === "") return ungrounded(key, value, null, "no evidence quote was given");
  if (!quoteOccursIn(evidence, emailText)) return ungrounded(key, value, evidence, "evidence quote not found in the email");

  const quote = normaliseForMatch(evidence);
  const v = value.trim();
  const notInQuote = "the value does not appear in its evidence quote";
  switch (key) {
    case "contact_email":
      if (!quote.toLowerCase().includes(v.toLowerCase())) return ungrounded(key, value, evidence, notInQuote);
      break;
    case "pieces":
      if (!/^\d+$/.test(v) || Number(v) === 0) return ungrounded(key, value, evidence, "the piece count is not a whole number");
      if (!pieceCountIn(Number(v), quote)) return ungrounded(key, value, evidence, `${v} is not written in its evidence quote`);
      break;
    case "gross_weight":
    case "volume":
      if (!quote.includes(normaliseForMatch(v))) return ungrounded(key, value, evidence, notInQuote);
      break;
    case "incoterm":
      if (!new RegExp(String.raw`\b${escapeRegExp(v)}\b`, "i").test(quote)) return ungrounded(key, value, evidence, notInQuote);
      break;
    case "dg_class": {
      const inQuote = new Set(digitRuns(quote));
      const missing = digitRuns(v).filter((d) => !inQuote.has(d));
      if (missing.length > 0) return ungrounded(key, value, evidence, `${missing.join(", ")} is not written in its evidence quote`);
      break;
    }
  }
  return { key, value, evidence, status: "grounded" };
}
