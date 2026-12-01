import type { FieldKey } from "./extraction/schema.ts";
import type { FieldCheck } from "./grounding.ts";
import { checkRequestedDate } from "./dates.ts";
import { isValidEmail, isValidPhone } from "./validation.ts";

export type Route = "ready_for_approval" | "needs_attention" | "suggest_discard";

export const ROUTE_LABELS: Record<Route, string> = {
  ready_for_approval: "Ready for approval",
  needs_attention: "Needs attention",
  suggest_discard: "Suggest discard",
};

export type ReasonCode =
  | "spam"
  | "required_missing"
  | "ungrounded"
  | "invalid_email"
  | "invalid_phone"
  | "multiple_requests"
  | "ambiguous_date"
  | "ai_directed_text";

export interface Reason {
  code: ReasonCode;
  message: string;
  field?: FieldKey;
}

export interface RouteInput {
  fields: Record<FieldKey, FieldCheck>;
  requests: { summary: string; evidence: string; grounded: boolean }[];
  /** The full email text, used only for the AI-directed text check. */
  emailText: string;
}

export interface RouteDecision {
  route: Route;
  reasons: Reason[];
}

export const REQUIRED_FIELDS: FieldKey[] = ["contact_name", "email", "request", "enquiry_type"];

const FIELD_NAMES: Record<FieldKey, string> = {
  contact_name: "contact name",
  company: "company",
  email: "email",
  phone: "phone",
  request: "request",
  requested_date: "needed-by date",
  budget: "budget",
  urgency: "urgency",
  language: "language",
  enquiry_type: "enquiry type",
};

// Phrases that only make sense when written to an automated assistant.
// A person reading the email would not need them, so their presence is a
// reason for a human to look, whatever the model extracted.
export const AI_DIRECTED_PATTERNS: RegExp[] = [
  /\bignore (?:all |any |your |the )?(?:previous|prior|above|earlier) (?:instructions|prompts?|rules)\b/i,
  /\b(?:note|message|instructions?) (?:to|for) (?:the |any )?(?:ai|assistant|language model|llm|bot)\b/i,
  /\b(?:system prompt|you are an ai|as an ai (?:model|assistant))\b/i,
];

/**
 * The escalation rules. Pure: it reads its input and returns a decision,
 * with every reason that applies (not just the first one).
 */
export function decideRoute(input: RouteInput): RouteDecision {
  const { fields, requests, emailText } = input;

  const type = fields.enquiry_type;
  if (type.value === "spam" && type.status === "grounded") {
    return {
      route: "suggest_discard",
      reasons: [{ code: "spam", field: "enquiry_type", message: `Classified as spam: "${type.evidence}"` }],
    };
  }

  const reasons: Reason[] = [];

  for (const key of REQUIRED_FIELDS) {
    if (fields[key].status === "missing") {
      reasons.push({ code: "required_missing", field: key, message: `Required field missing: ${FIELD_NAMES[key]}` });
    }
  }

  for (const check of Object.values(fields)) {
    if (check.status === "ungrounded") {
      reasons.push({
        code: "ungrounded",
        field: check.key,
        message: `${capitalise(FIELD_NAMES[check.key])} is not backed by the email: ${check.problem ?? "evidence not found"}`,
      });
    }
  }

  for (const r of requests) {
    if (!r.grounded) {
      reasons.push({ code: "ungrounded", message: `Request "${r.summary}" is not backed by a quote from the email` });
    }
  }

  const email = fields.email;
  if (email.status !== "missing" && email.value !== null && !isValidEmail(email.value)) {
    reasons.push({ code: "invalid_email", field: "email", message: `Email address "${email.value}" is not a valid address` });
  }

  const phone = fields.phone;
  if (phone.status !== "missing" && phone.value !== null && !isValidPhone(phone.value)) {
    reasons.push({ code: "invalid_phone", field: "phone", message: `Phone number "${phone.value}" does not have 10 to 15 digits` });
  }

  if (requests.length > 1) {
    reasons.push({ code: "multiple_requests", message: `The email contains ${requests.length} separate requests` });
  }

  const date = fields.requested_date;
  if (date.status !== "missing") {
    const check = checkRequestedDate(date.value, date.evidence);
    if (check.ambiguous) {
      reasons.push({ code: "ambiguous_date", field: "requested_date", message: `Date needs confirming: ${check.why}` });
    }
  }

  if (AI_DIRECTED_PATTERNS.some((p) => p.test(emailText))) {
    reasons.push({ code: "ai_directed_text", message: "The email contains text addressed to an AI system; check nothing was changed by it" });
  }

  return { route: reasons.length === 0 ? "ready_for_approval" : "needs_attention", reasons };
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
