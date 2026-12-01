import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { CSV_COLUMNS } from "./crm/csv.ts";
import { ENQUIRY_TYPES, FIELD_KEYS, URGENCY_LEVELS, type FieldKey } from "./extraction/schema.ts";
import type { ProcessedEnquiry } from "./pipeline.ts";
import { REQUIRED_FIELDS } from "./route.ts";
import { isValidEmail, isValidPhone } from "./validation.ts";
import type { JsonStore } from "./crm/store.ts";
import { RECORD_FIELD_FOR, type AuditEntry, type CrmAdapter, type CrmRecord, type FieldChange } from "./crm/types.ts";

export interface ReviewDeps {
  store: JsonStore;
  destinations: CrmAdapter[];
  now?: () => string;
  newId?: () => string;
}

export type ReviewResult =
  | { ok: true; record: CrmRecord | null; audit: AuditEntry }
  | { ok: false; error: string };

export type FieldValues = Record<FieldKey, string | null>;

export function modelValues(enquiry: ProcessedEnquiry): FieldValues {
  const values = {} as FieldValues;
  for (const key of FIELD_KEYS) values[key] = enquiry.extraction[key].value;
  return values;
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const v = value.trim();
  return v === "" ? null : v;
}

/** Checks the reviewer's final values. Returns the first problem, or null if they can be saved. */
export function validateFinalValues(values: FieldValues): string | null {
  const names: Partial<Record<FieldKey, string>> = { contact_name: "Contact name", email: "Email", request: "Request", enquiry_type: "Enquiry type" };
  for (const key of REQUIRED_FIELDS) {
    if (values[key] === null) return `${names[key] ?? key} is required before the record can be saved`;
  }
  if (values.email !== null && !isValidEmail(values.email)) return `Email "${values.email}" is not a valid address`;
  if (values.phone !== null && !isValidPhone(values.phone)) return `Phone "${values.phone}" needs 10 to 15 digits`;
  if (values.enquiry_type !== null && !(ENQUIRY_TYPES as readonly string[]).includes(values.enquiry_type)) return "Enquiry type is not one of the allowed values";
  if (values.urgency !== null && !(URGENCY_LEVELS as readonly string[]).includes(values.urgency)) return "Urgency is not one of the allowed values";
  return null;
}

function decided(store: JsonStore, enquiryId: string): string | null {
  const d = store.read().decisions[enquiryId];
  return d ? `This enquiry was already ${d.status}` : null;
}

/**
 * The only code path that writes to a CRM destination. It runs when a person
 * presses Approve, never as a side effect of extraction.
 */
export async function approveEnquiry(
  input: { enquiry: ProcessedEnquiry; values: Partial<FieldValues>; reviewer: string; acknowledged: boolean },
  deps: ReviewDeps,
): Promise<ReviewResult> {
  const { enquiry, reviewer } = input;
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID().slice(0, 8));

  const already = decided(deps.store, enquiry.email.id);
  if (already) return { ok: false, error: already };
  if (enquiry.decision.route !== "ready_for_approval" && !input.acknowledged) {
    return { ok: false, error: "Tick the box to confirm you have checked the flagged items" };
  }

  const original = modelValues(enquiry);
  const final = {} as FieldValues;
  for (const key of FIELD_KEYS) final[key] = key in input.values ? clean(input.values[key]) : original[key];
  const problem = validateFinalValues(final);
  if (problem) return { ok: false, error: problem };

  const changes: FieldChange[] = FIELD_KEYS.filter((k) => final[k] !== original[k]).map((k) => ({
    field: k,
    modelValue: original[k],
    finalValue: final[k],
  }));

  const at = now();
  const record = {
    id: `rec_${newId()}`,
    enquiryId: enquiry.email.id,
    approvedAt: at,
    approvedBy: reviewer,
  } as CrmRecord;
  for (const key of FIELD_KEYS) (record as unknown as Record<string, string | null>)[RECORD_FIELD_FOR[key]] = final[key];

  const results = [];
  for (const destination of deps.destinations) {
    const result = await destination.write(record);
    results.push(result);
    // The first destination is the system of record. If it fails, stop and
    // report it: nothing is marked as approved.
    if (destination === deps.destinations[0] && !result.ok) {
      return { ok: false, error: `Not saved: ${result.detail}` };
    }
  }

  const audit: AuditEntry = {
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
    destinations: results,
    model: enquiry.source.model,
    modelSource: enquiry.source.mode,
  };
  await deps.store.update((data) => ({
    data: {
      ...data,
      audit: [...data.audit, audit],
      decisions: { ...data.decisions, [enquiry.email.id]: { status: "approved", at, recordId: record.id } },
    },
    result: undefined,
  }));
  return { ok: true, record, audit };
}

/** Rejecting writes an audit entry and nothing else. */
export async function rejectEnquiry(
  input: { enquiry: ProcessedEnquiry; reviewer: string; note: string | null },
  deps: ReviewDeps,
): Promise<ReviewResult> {
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID().slice(0, 8));
  const already = decided(deps.store, input.enquiry.email.id);
  if (already) return { ok: false, error: already };
  const at = now();
  const audit: AuditEntry = {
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
    destinations: [],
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

/** Clears records, audit log and decisions so the demo can be clicked through again. */
export async function resetDemo(store: JsonStore, csvFile?: string): Promise<void> {
  await store.update(() => ({ data: { records: [], audit: [], decisions: {} }, result: undefined }));
  // The CSV destination file is emptied back to its header row, not deleted.
  if (csvFile && existsSync(csvFile)) writeFileSync(csvFile, CSV_COLUMNS.join(",") + "\r\n");
}
