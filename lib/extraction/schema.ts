import { z } from "zod";

// One schema is the single source of truth. The JSON Schema sent to the model
// (live API call and the recording script) is generated from it, and every
// model output is validated against it before anything else touches it.

const evidence = z
  .string()
  .nullable()
  .describe("A short span copied character for character from the email that supports the value. null when value is null.");

function field(valueDescription: string) {
  return z.strictObject({
    value: z.string().nullable().describe(valueDescription),
    evidence,
  });
}

export const ENQUIRY_TYPES = ["new_business", "support", "complaint", "spam", "other"] as const;
export const URGENCY_LEVELS = ["high", "normal", "low"] as const;

export const ExtractionSchema = z.strictObject({
  contact_name: field("Full name of the person who wrote the enquiry, as they sign or introduce themselves. null if not given."),
  company: field("The sender's company or organisation name. null if not stated."),
  email: field("The sender's email address for replies. null if none appears."),
  phone: field("The sender's phone number as written. If several, the one they ask to be called on. null if none."),
  request: field("What they are asking for, as a short English summary of at most 12 words."),
  requested_date: field(
    "The date or deadline they need it by. Use YYYY-MM-DD only if the email states one unambiguous calendar date; otherwise copy the phrase as written (for example 'next Friday'). null if no date or deadline.",
  ),
  budget: field(
    "Budget if stated, as '<amount> <ISO 4217 code>' or '<min>-<max> <ISO 4217 code>' with plain digits, for example '1500 GBP'. null if no budget is stated.",
  ),
  urgency: z.strictObject({
    value: z
      .enum(URGENCY_LEVELS)
      .nullable()
      .describe("high if the sender signals urgency, low if they say there is no rush, normal if they explicitly say standard timing is fine. null if the email gives no signal."),
    evidence,
  }),
  language: z.strictObject({
    value: z.string().nullable().describe("Language of the email body as a BCP 47 tag, for example 'en', 'zh-Hant', 'es', 'de'."),
    evidence,
  }),
  enquiry_type: z.strictObject({
    value: z
      .enum(ENQUIRY_TYPES)
      .nullable()
      .describe("new_business: wants a quote, order or new work. support: existing customer needs help or information about an order. complaint: unhappy about something already delivered. spam: unsolicited marketing, scams or phishing. other: anything else."),
    evidence,
  }),
  separate_requests: z
    .array(
      z.strictObject({
        summary: z.string().describe("Short English summary of this request."),
        evidence: z.string().describe("Span copied character for character from the email."),
      }),
    )
    .describe("Each distinct thing the sender asks for that would need separate handling. Items in the same order or quote count as one request. Empty for spam."),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
export type EnquiryType = (typeof ENQUIRY_TYPES)[number];

export const FIELD_KEYS = [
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
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export const FIELD_LABELS: Record<FieldKey, string> = {
  contact_name: "Contact name",
  company: "Company",
  email: "Email",
  phone: "Phone",
  request: "Request",
  requested_date: "Needed by",
  budget: "Budget",
  urgency: "Urgency",
  language: "Language",
  enquiry_type: "Enquiry type",
};

// The "$schema" key is dropped: neither the Messages API nor the CLI needs it,
// and the CLI's validator rejects the draft 2020-12 identifier.
const { $schema: _unused, ...generated } = z.toJSONSchema(ExtractionSchema, { target: "draft-7" }) as Record<string, unknown>;
export const EXTRACTION_JSON_SCHEMA: Record<string, unknown> = generated;
