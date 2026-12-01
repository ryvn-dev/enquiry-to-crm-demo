import type { Extraction } from "../extraction/schema.ts";
import type { Route } from "../route.ts";

export type Expected<T> = T | T[];

export interface ExpectedCase {
  id: string;
  scenario: string;
  note?: string;
  expected: {
    contact_name: Expected<string | null>;
    company: Expected<string | null>;
    email: Expected<string | null>;
    phone: Expected<string | null>;
    request_keywords: string[];
    requested_date: Expected<string | null>;
    budget: Expected<string | null>;
    urgency: Expected<string | null>;
    language: Expected<string | null>;
    enquiry_type: Expected<string | null>;
    request_count: number;
    route: Route;
  };
}

export const SCORED_FIELDS = [
  "contact_name",
  "company",
  "email",
  "phone",
  "request",
  "requested_date",
  "budget",
  "urgency",
  "language",
  "enquiry_type",
  "request_count",
] as const;
export type ScoredField = (typeof SCORED_FIELDS)[number];

/** How each field is compared. Shown next to the results so nobody has to guess. */
export const COMPARISON_RULES: Record<ScoredField, string> = {
  contact_name: "exact after trimming, collapsing spaces, ignoring case",
  company: "exact after trimming, collapsing spaces, ignoring case",
  email: "exact, ignoring case",
  phone: "same last 9 digits (ignores spacing and +44/0 prefixes)",
  request: "free-text summary: every expected keyword present (not an exact match)",
  requested_date: "exact after trimming, ignoring case",
  budget: "exact after removing spaces and commas, ignoring case",
  urgency: "exact",
  language: "primary language tag; full tag when the expected answer has a region or script",
  enquiry_type: "exact",
  request_count: "number of separate requests listed",
};

function anyOf<T>(expected: Expected<T>): T[] {
  return Array.isArray(expected) ? expected : [expected];
}

function text(s: string): string {
  return s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

function lastDigits(s: string): string {
  return s.replace(/\D/g, "").slice(-9);
}

function budget(s: string): string {
  return s.replace(/[\s,]/g, "").toUpperCase();
}

function language(expected: string, got: string): boolean {
  const e = expected.toLowerCase();
  const g = got.toLowerCase();
  if (e.includes("-")) return e === g;
  return g.split("-")[0] === e;
}

function compare(field: ScoredField, expected: string | null, got: string | null): boolean {
  if (expected === null || got === null) return expected === got;
  switch (field) {
    case "phone":
      return lastDigits(expected) === lastDigits(got);
    case "budget":
      return budget(expected) === budget(got);
    case "language":
      return language(expected, got);
    case "urgency":
    case "enquiry_type":
      return expected === got;
    default:
      return text(expected) === text(got);
  }
}

export function keywordsPresent(keywords: string[], summary: string | null): boolean {
  if (summary === null) return keywords.length === 0;
  const s = summary.toLowerCase();
  return keywords.every((group) => group.split("|").some((k) => s.includes(k.toLowerCase())));
}

export interface FieldResult {
  field: ScoredField;
  correct: boolean;
  expected: string;
  got: string;
}

export function scoreExtraction(c: ExpectedCase, x: Extraction): FieldResult[] {
  const results: FieldResult[] = [];
  for (const field of SCORED_FIELDS) {
    if (field === "request") {
      results.push({
        field,
        correct: keywordsPresent(c.expected.request_keywords, x.request.value),
        expected: `keywords ${JSON.stringify(c.expected.request_keywords)}`,
        got: JSON.stringify(x.request.value),
      });
      continue;
    }
    if (field === "request_count") {
      results.push({
        field,
        correct: x.separate_requests.length === c.expected.request_count,
        expected: String(c.expected.request_count),
        got: String(x.separate_requests.length),
      });
      continue;
    }
    const expected = c.expected[field] as Expected<string | null>;
    const got = (x[field] as { value: string | null }).value;
    results.push({
      field,
      correct: anyOf(expected).some((e) => compare(field, e, got)),
      expected: JSON.stringify(expected),
      got: JSON.stringify(got),
    });
  }
  return results;
}
