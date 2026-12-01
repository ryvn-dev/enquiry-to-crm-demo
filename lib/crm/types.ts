import type { FieldKey } from "../extraction/schema.ts";

/** The record written to a destination after a person approves a draft. */
export interface CrmRecord {
  id: string;
  enquiryId: string;
  approvedAt: string;
  approvedBy: string;
  contactName: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  request: string | null;
  requestedDate: string | null;
  budget: string | null;
  urgency: string | null;
  language: string | null;
  enquiryType: string | null;
}

export const RECORD_FIELD_FOR: Record<FieldKey, keyof CrmRecord> = {
  contact_name: "contactName",
  company: "company",
  email: "email",
  phone: "phone",
  request: "request",
  requested_date: "requestedDate",
  budget: "budget",
  urgency: "urgency",
  language: "language",
  enquiry_type: "enquiryType",
};

export interface WriteResult {
  destination: string;
  ok: boolean;
  detail: string;
}

/**
 * A place an approved record is written to. Add a destination by
 * implementing this interface and listing it in lib/crm/destinations.ts.
 */
export interface CrmAdapter {
  readonly id: string;
  readonly label: string;
  write(record: CrmRecord): Promise<WriteResult>;
}

export interface FieldChange {
  field: FieldKey;
  modelValue: string | null;
  finalValue: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  enquiryId: string;
  action: "approved" | "rejected";
  reviewer: string;
  /** Route the rules suggested when the reviewer acted. */
  suggestedRoute: string;
  reasons: string[];
  /** Fields the reviewer changed, with the model's original value next to the final one. */
  changes: FieldChange[];
  note: string | null;
  recordId: string | null;
  destinations: WriteResult[];
  model: string;
  modelSource: string;
}

export interface Decision {
  status: "approved" | "rejected";
  at: string;
  recordId: string | null;
}
