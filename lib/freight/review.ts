import { randomUUID } from "node:crypto";
import path from "node:path";
import { JsonStore } from "../crm/store.ts";
import type { Decision } from "../crm/types.ts";
import { dataDir } from "../paths.ts";
import { isValidEmail } from "../validation.ts";
import type { ProcessedFreight } from "./pipeline.ts";
import { INCOTERMS_2020 } from "./route.ts";
import { DG_ANSWERS, FREIGHT_FIELD_KEYS, MODES, type RequirementKind } from "./schema.ts";
import type { ConversionCheck } from "./units.ts";

// Approving a freight draft saves a quote request record to its own store
// (data/freight-store.json). As in the general scenario, this is the only
// write path and it runs only when a person presses Approve.

/** Every value the reviewer can edit: the single fields plus the two normalised numbers. */
export const FREIGHT_EDIT_KEYS = [...FREIGHT_FIELD_KEYS, "gross_weight_kg", "volume_cbm"] as const;
export type FreightEditKey = (typeof FREIGHT_EDIT_KEYS)[number];
export type FreightValues = Record<FreightEditKey, string | null>;

export interface FreightRecord {
  id: string;
  enquiryId: string;
  approvedAt: string;
  approvedBy: string;
  values: FreightValues;
  grossWeightKg: number;
  volumeCbm: number | null;
  pieces: number | null;
  specialRequirements: { kind: RequirementKind; detail: string }[];
  shipments: string[];
}

export interface FreightChange {
  field: FreightEditKey;
  modelValue: string | null;
  finalValue: string | null;
}

export interface FreightAuditEntry {
  id: string;
  at: string;
  enquiryId: string;
  action: "approved" | "rejected";
  reviewer: string;
  suggestedRoute: string;
  reasons: string[];
  changes: FreightChange[];
  note: string | null;
  recordId: string | null;
  model: string;
  modelSource: string;
}

export type FreightStore = JsonStore<FreightRecord, FreightAuditEntry>;

const stores = new Map<string, FreightStore>();

export function freightStoreFile(): string {
  return path.join(dataDir(), "freight-store.json");
}

/** One store instance per file, so every write in the process goes through one queue. */
export function getFreightStore(file: string = freightStoreFile()): FreightStore {
  let store = stores.get(file);
  if (!store) {
    store = new JsonStore<FreightRecord, FreightAuditEntry>(file);
    stores.set(file, store);
  }
  return store;
}

function formatNumber(n: number, decimals: number): string {
  return String(Math.round(n * 10 ** decimals) / 10 ** decimals);
}

/** The number the draft offers: the model's when the code verified it, the code's when the model gave none, otherwise empty. */
export function trustedNumber(check: ConversionCheck, decimals: number): string | null {
  if (check.status === "verified" && check.model !== null) return formatNumber(check.model, decimals);
  if (check.status === "computed" && check.computed !== null) return formatNumber(check.computed, decimals);
  return null;
}

/**
 * The draft as the reviewer first sees it. A kg or CBM figure is filled in only
 * when the code verified the arithmetic and the figure it started from is in
 * the email; otherwise it is left empty for the reviewer, never guessed.
 */
export function freightDraftValues(enquiry: ProcessedFreight): FreightValues {
  const values = {} as FreightValues;
  for (const key of FREIGHT_FIELD_KEYS) {
    const v = enquiry.extraction[key].value;
    values[key] = v === null ? null : String(v);
  }
  values.gross_weight_kg = enquiry.fields.gross_weight.status === "grounded" ? trustedNumber(enquiry.weight, 1) : null;
  values.volume_cbm = enquiry.fields.volume.status === "grounded" ? trustedNumber(enquiry.volume, 3) : null;
  return values;
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const v = value.trim();
  return v === "" ? null : v;
}

function positiveNumber(v: string): number | null {
  if (!/^\d+(?:\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  return n > 0 ? n : null;
}

/** Checks the reviewer's final values. Returns the first problem, or null if they can be saved. */
export function validateFreightValues(values: FreightValues): string | null {
  if (values.email_type !== "quote_request") {
    return `Only quote requests can be saved as a quote request record (this email is marked ${values.email_type ?? "not set"})`;
  }
  if (values.contact_email === null) return "Contact email is required before the record can be saved";
  if (!isValidEmail(values.contact_email)) return `Contact email "${values.contact_email}" is not a valid address`;
  if (values.origin === null) return "Origin is required before the record can be saved";
  if (values.destination === null) return "Destination is required before the record can be saved";
  if (values.gross_weight_kg === null) return "Gross weight in kg is required before the record can be saved";
  if (positiveNumber(values.gross_weight_kg) === null) return `Gross weight in kg must be a positive number, for example 612.4 (got "${values.gross_weight_kg}")`;
  if (values.volume_cbm !== null && positiveNumber(values.volume_cbm) === null) return `Volume in CBM must be a positive number or empty (got "${values.volume_cbm}")`;
  if (values.pieces !== null && !/^[1-9]\d*$/.test(values.pieces)) return `Pieces must be a whole number or empty (got "${values.pieces}")`;
  if (values.mode !== null && !(MODES as readonly string[]).includes(values.mode)) return "Mode is not one of the allowed values";
  if (values.dangerous_goods !== null && !(DG_ANSWERS as readonly string[]).includes(values.dangerous_goods)) return "Dangerous goods must be yes, no or not stated";
  if (values.incoterm !== null && !(INCOTERMS_2020 as readonly string[]).includes(values.incoterm.toUpperCase())) {
    return `"${values.incoterm}" is not an Incoterms 2020 rule; use one of ${INCOTERMS_2020.join(", ")} or leave it empty`;
  }
  return null;
}

function decided(store: FreightStore, enquiryId: string): string | null {
  const d: Decision | undefined = store.read().decisions[enquiryId];
  return d ? `This email was already ${d.status}` : null;
}

export type FreightReviewResult = { ok: true; record: FreightRecord | null; audit: FreightAuditEntry } | { ok: false; error: string };

export interface FreightReviewDeps {
  store: FreightStore;
  now?: () => string;
  newId?: () => string;
}

/** The only code path that saves a freight quote request record. */
export async function approveFreight(
  input: { enquiry: ProcessedFreight; values: Partial<FreightValues>; reviewer: string; acknowledged: boolean },
  deps: FreightReviewDeps,
): Promise<FreightReviewResult> {
  const { enquiry, reviewer } = input;
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID().slice(0, 8));

  const already = decided(deps.store, enquiry.email.id);
  if (already) return { ok: false, error: already };
  if (enquiry.decision.route !== "ready_for_approval" && !input.acknowledged) {
    return { ok: false, error: "Tick the box to confirm you have checked the flagged items" };
  }

  const original = freightDraftValues(enquiry);
  const final = {} as FreightValues;
  for (const key of FREIGHT_EDIT_KEYS) final[key] = key in input.values ? clean(input.values[key]) : original[key];
  if (final.incoterm !== null) final.incoterm = final.incoterm.toUpperCase();
  const problem = validateFreightValues(final);
  if (problem) return { ok: false, error: problem };

  const changes: FreightChange[] = FREIGHT_EDIT_KEYS.filter((k) => final[k] !== original[k]).map((k) => ({
    field: k,
    modelValue: original[k],
    finalValue: final[k],
  }));

  const at = now();
  const record: FreightRecord = {
    id: `frq_${newId()}`,
    enquiryId: enquiry.email.id,
    approvedAt: at,
    approvedBy: reviewer,
    values: final,
    grossWeightKg: Number(final.gross_weight_kg),
    volumeCbm: final.volume_cbm === null ? null : Number(final.volume_cbm),
    pieces: final.pieces === null ? null : Number(final.pieces),
    specialRequirements: enquiry.requirements.filter((r) => r.grounded).map((r) => ({ kind: r.kind, detail: r.summary })),
    shipments: enquiry.shipments.map((s) => s.summary),
  };
  const audit: FreightAuditEntry = {
    id: `aud_${newId()}`,
    at,
    enquiryId: enquiry.email.id,
    action: "approved",
    reviewer,
    suggestedRoute: enquiry.decision.route,
    reasons: enquiry.decision.reasons.map((r) => r.message),
    changes,
    note: null,
    recordId: record.id,
    model: enquiry.source.model,
    modelSource: enquiry.source.mode,
  };
  const saved = await deps.store.update((data) => {
    if (data.decisions[enquiry.email.id] || data.records.some((r) => r.enquiryId === enquiry.email.id)) {
      return { data, result: false };
    }
    return {
      data: {
        records: [...data.records, record],
        audit: [...data.audit, audit],
        decisions: { ...data.decisions, [enquiry.email.id]: { status: "approved", at, recordId: record.id } },
      },
      result: true,
    };
  });
  if (!saved) return { ok: false, error: "This email was already decided" };
  return { ok: true, record, audit };
}

/** Rejecting writes an audit entry and nothing else. */
export async function rejectFreight(
  input: { enquiry: ProcessedFreight; reviewer: string; note: string | null },
  deps: FreightReviewDeps,
): Promise<FreightReviewResult> {
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID().slice(0, 8));
  const already = decided(deps.store, input.enquiry.email.id);
  if (already) return { ok: false, error: already };
  const at = now();
  const audit: FreightAuditEntry = {
    id: `aud_${newId()}`,
    at,
    enquiryId: input.enquiry.email.id,
    action: "rejected",
    reviewer: input.reviewer,
    suggestedRoute: input.enquiry.decision.route,
    reasons: input.enquiry.decision.reasons.map((r) => r.message),
    changes: [],
    note: clean(input.note),
    recordId: null,
    model: input.enquiry.source.model,
    modelSource: input.enquiry.source.mode,
  };
  await deps.store.update((data) => ({
    data: {
      ...data,
      audit: [...data.audit, audit],
      decisions: { ...data.decisions, [input.enquiry.email.id]: { status: "rejected", at, recordId: null } },
    },
    result: undefined,
  }));
  return { ok: true, record: null, audit };
}

/** Clears freight records, audit entries and decisions. */
export async function resetFreightDemo(store: FreightStore): Promise<void> {
  await store.update(() => ({ data: { records: [], audit: [], decisions: {} }, result: undefined }));
}
