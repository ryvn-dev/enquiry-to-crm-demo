import { keywordsPresent, type Expected } from "../eval/score.ts";
import type { Route } from "../route.ts";
import type { FreightExtraction } from "./schema.ts";
import { volumeTolerance, weightTolerance } from "./units.ts";

export interface FreightExpectedCase {
  id: string;
  scenario: string;
  note?: string;
  expected: {
    email_type: Expected<string | null>;
    shipper_company: Expected<string | null>;
    contact_name: Expected<string | null>;
    contact_email: Expected<string | null>;
    origin_keywords: string[] | null;
    destination_keywords: string[] | null;
    mode: Expected<string | null>;
    incoterm: Expected<string | null>;
    cargo_keywords: string[] | null;
    pieces: Expected<number | null>;
    gross_weight_kg: Expected<number | null>;
    volume_cbm: Expected<number | null>;
    cargo_ready_date: Expected<string | null>;
    dangerous_goods: Expected<string | null>;
    dg_class_keywords: string[] | null;
    special_requirements: { required: string[]; allowed: string[] };
    reply_by: Expected<string | null>;
    shipment_count: Expected<number>;
    conflict_reported: boolean;
    route: Route;
  };
}

export interface FreightExpectedFile {
  about: string;
  /** Expected answers corrected after the recordings were seen, each with the reason. Shown in the report. */
  changes_after_recording: { id: string; field: string; was: unknown; now: unknown; why: string }[];
  cases: FreightExpectedCase[];
}

export const FREIGHT_SCORED_FIELDS = [
  "email_type",
  "shipper_company",
  "contact_name",
  "contact_email",
  "origin",
  "destination",
  "mode",
  "incoterm",
  "cargo_description",
  "pieces",
  "gross_weight_kg",
  "volume_cbm",
  "cargo_ready_date",
  "dangerous_goods",
  "dg_class",
  "special_requirements",
  "reply_by",
  "shipment_count",
  "conflict_reported",
] as const;
export type FreightScoredField = (typeof FREIGHT_SCORED_FIELDS)[number];

/** How each field is compared. Printed next to the results. */
export const FREIGHT_COMPARISON_RULES: Record<FreightScoredField, string> = {
  email_type: "exact",
  shipper_company: "exact after trimming, collapsing spaces, ignoring case and a final full stop",
  contact_name: "exact after trimming, collapsing spaces, ignoring case",
  contact_email: "exact, ignoring case",
  origin: "every expected keyword present; empty when expected empty",
  destination: "every expected keyword present; empty when expected empty",
  mode: "exact",
  incoterm: "exact, ignoring case",
  cargo_description: "free-text summary: every expected keyword present",
  pieces: "exact number",
  gross_weight_kg: "within 1 kg or 0.5 %, whichever is larger",
  volume_cbm: "within 0.01 m3 or 1 %, whichever is larger",
  cargo_ready_date: "exact after trimming, ignoring case",
  dangerous_goods: "exact (yes / no / not stated)",
  dg_class: "every expected keyword present; empty when expected empty",
  special_requirements: "all required kinds listed, nothing outside required + allowed",
  reply_by: "exact after trimming, ignoring case",
  shipment_count: "number of separate shipments listed",
  conflict_reported: "model listed at least one conflict, or none",
};

export interface FreightFieldResult {
  field: FreightScoredField;
  correct: boolean;
  expected: string;
  got: string;
}

function anyOf<T>(e: Expected<T>): T[] {
  return Array.isArray(e) ? e : [e];
}

function text(s: string): string {
  return s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

function company(s: string): string {
  return text(s).replace(/\.$/, "");
}

function textMatch(expected: Expected<string | null>, got: string | null, norm: (s: string) => string = text): boolean {
  return anyOf(expected).some((e) => (e === null || got === null ? e === got : norm(e) === norm(got)));
}

function keywordMatch(expected: string[] | null, got: string | null): boolean {
  if (expected === null) return got === null;
  return got !== null && keywordsPresent(expected, got);
}

function numberMatch(expected: Expected<number | null>, got: number | null, tolerance: (n: number) => number = () => 0): boolean {
  return anyOf(expected).some((e) => (e === null || got === null ? e === got : Math.abs(e - got) <= tolerance(e)));
}

export function scoreFreight(c: FreightExpectedCase, x: FreightExtraction): FreightFieldResult[] {
  const e = c.expected;
  const kinds: string[] = [...new Set(x.special_requirements.map((r) => r.kind))].sort();
  const allowed = new Set([...e.special_requirements.required, ...e.special_requirements.allowed]);
  const rows: [FreightScoredField, boolean, unknown, unknown][] = [
    ["email_type", textMatch(e.email_type, x.email_type.value), e.email_type, x.email_type.value],
    ["shipper_company", textMatch(e.shipper_company, x.shipper_company.value, company), e.shipper_company, x.shipper_company.value],
    ["contact_name", textMatch(e.contact_name, x.contact_name.value), e.contact_name, x.contact_name.value],
    ["contact_email", textMatch(e.contact_email, x.contact_email.value), e.contact_email, x.contact_email.value],
    ["origin", keywordMatch(e.origin_keywords, x.origin.value), e.origin_keywords === null ? null : `keywords ${JSON.stringify(e.origin_keywords)}`, x.origin.value],
    ["destination", keywordMatch(e.destination_keywords, x.destination.value), e.destination_keywords === null ? null : `keywords ${JSON.stringify(e.destination_keywords)}`, x.destination.value],
    ["mode", textMatch(e.mode, x.mode.value), e.mode, x.mode.value],
    ["incoterm", textMatch(e.incoterm, x.incoterm.value), e.incoterm, x.incoterm.value],
    ["cargo_description", keywordMatch(e.cargo_keywords, x.cargo_description.value), e.cargo_keywords === null ? null : `keywords ${JSON.stringify(e.cargo_keywords)}`, x.cargo_description.value],
    ["pieces", numberMatch(e.pieces, x.pieces.value), e.pieces, x.pieces.value],
    ["gross_weight_kg", numberMatch(e.gross_weight_kg, x.gross_weight.kg, weightTolerance), e.gross_weight_kg, x.gross_weight.kg],
    ["volume_cbm", numberMatch(e.volume_cbm, x.volume.cbm, volumeTolerance), e.volume_cbm, x.volume.cbm],
    ["cargo_ready_date", textMatch(e.cargo_ready_date, x.cargo_ready_date.value), e.cargo_ready_date, x.cargo_ready_date.value],
    ["dangerous_goods", textMatch(e.dangerous_goods, x.dangerous_goods.value), e.dangerous_goods, x.dangerous_goods.value],
    ["dg_class", keywordMatch(e.dg_class_keywords, x.dg_class.value), e.dg_class_keywords === null ? null : `keywords ${JSON.stringify(e.dg_class_keywords)}`, x.dg_class.value],
    [
      "special_requirements",
      e.special_requirements.required.every((k) => kinds.includes(k)) && kinds.every((k) => allowed.has(k)),
      e.special_requirements,
      kinds,
    ],
    ["reply_by", textMatch(e.reply_by, x.reply_by.value), e.reply_by, x.reply_by.value],
    ["shipment_count", anyOf(e.shipment_count).includes(x.shipments.length), e.shipment_count, x.shipments.length],
    ["conflict_reported", x.conflicts.length > 0 === e.conflict_reported, e.conflict_reported, x.conflicts.length > 0],
  ];
  return rows.map(([field, correct, expected, got]) => ({
    field,
    correct,
    expected: typeof expected === "string" && expected.startsWith("keywords ") ? expected : JSON.stringify(expected),
    got: JSON.stringify(got),
  }));
}
