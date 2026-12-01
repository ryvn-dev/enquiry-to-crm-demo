import { z } from "zod";

// The freight quote request scenario: one schema, the single source of truth,
// as in lib/extraction/schema.ts. The JSON Schema sent to the model is
// generated from it and every model output is validated against it.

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

export const EMAIL_TYPES = ["quote_request", "existing_shipment", "sales_pitch", "newsletter", "phishing", "job_application", "other"] as const;
export const DISCARD_TYPES: readonly EmailType[] = ["sales_pitch", "newsletter", "phishing", "job_application"];
export const MODES = ["air", "sea_fcl", "sea_lcl", "road"] as const;
export const REQUIREMENT_KINDS = ["temperature_control", "insurance", "customs_clearance", "liftgate", "other"] as const;
export const DG_ANSWERS = ["yes", "no"] as const;

export const FreightExtractionSchema = z.strictObject({
  email_type: z.strictObject({
    value: z
      .enum(EMAIL_TYPES)
      .nullable()
      .describe(
        "quote_request: wants a price for moving goods. existing_shipment: tracking, status, documents or changes for a shipment already booked. sales_pitch: a carrier, agent or vendor selling their own services or rates. newsletter: bulletins and market updates. phishing: credential or payment scams. job_application: someone applying for work. other: anything else.",
      ),
    evidence,
  }),
  shipper_company: field("The company that wants the goods moved, as written. null if not stated."),
  contact_name: field("Full name of the person asking, as they sign or introduce themselves. null if not given."),
  contact_email: field("The email address of the person asking, for replies. null if none appears."),
  origin: field("Pickup place for the goods: city, port or airport as written, followed by the country if stated. Keep any port or airport code. null if not stated."),
  destination: field("Delivery place for the goods: city, port or airport as written, followed by the country if stated. Keep any port or airport code. null if not stated."),
  mode: z.strictObject({
    value: z.enum(MODES).nullable().describe("How the goods should travel. null if the email does not say."),
    evidence,
  }),
  incoterm: field("The three-letter Incoterms code as written, in upper case, without the named place, for example 'FOB'. null if not stated."),
  cargo_description: field("What the goods are, as a short English summary of at most 8 words."),
  pieces: z.strictObject({
    value: z.number().nullable().describe("Number of packages (pallets, cartons, crates, boxes) as a whole number. null if only containers or no count is given."),
    evidence,
  }),
  gross_weight: z.strictObject({
    value: z.string().nullable().describe("The gross weight copied exactly as written, with its unit, for example '2,640 lbs' or '350 kg each'. null if not stated."),
    kg: z.number().nullable().describe("The total gross weight of the shipment in kilograms, rounded to one decimal. null if the unit is missing or unclear."),
    evidence,
  }),
  volume: z.strictObject({
    value: z
      .string()
      .nullable()
      .describe("The volume or the dimensions copied exactly as written, with units and with the package count when it is written next to them, for example '5.6 cbm' or '2 pallets 120x80x150 cm'. null if not stated."),
    cbm: z.number().nullable().describe("The total volume of the shipment in cubic metres, rounded to three decimals. null if it cannot be worked out from the email."),
    evidence,
  }),
  cargo_ready_date: field(
    "When the goods are ready for pickup. Use YYYY-MM-DD only if the email states one unambiguous calendar date; otherwise copy the words as written (for example 'ASAP' or 'next Tuesday'). null if not stated.",
  ),
  dangerous_goods: z.strictObject({
    value: z
      .enum(DG_ANSWERS)
      .nullable()
      .describe("yes if the email says the goods are dangerous goods or hazardous, or gives a UN number or DG class. no if it says they are not. null if the email does not say."),
    evidence,
  }),
  dg_class: field("The dangerous goods class and/or UN number as written, for example 'Class 9' or 'UN3481'. null if not given."),
  special_requirements: z
    .array(
      z.strictObject({
        kind: z.enum(REQUIREMENT_KINDS).describe("liftgate also covers tail-lift."),
        detail: z.string().describe("Short English description of what is asked for."),
        evidence: z.string().describe("Span copied character for character from the email."),
      }),
    )
    .describe("Each extra service or handling need the sender asks for. Empty if none."),
  reply_by: field(
    "When the sender wants our quote by. Use YYYY-MM-DD only if the email states one unambiguous calendar date; otherwise copy the words as written. null if not stated.",
  ),
  shipments: z
    .array(
      z.strictObject({
        summary: z.string().describe("Short English summary: origin, destination and cargo of this shipment."),
        evidence: z.string().describe("Span copied character for character from the email."),
      }),
    )
    .describe("Each separate shipment the sender wants priced. Empty when the email is not a quote request."),
  conflicts: z
    .array(
      z.strictObject({
        field: z.string().describe("Which figure conflicts, for example 'gross_weight'."),
        detail: z.string().describe("Short English description of the conflict."),
        evidence: z.array(z.string()).describe("The conflicting spans, each copied character for character from the email."),
      }),
    )
    .describe("Each figure the email gives two different values for, including a figure corrected later in a thread. Empty if none."),
});

export type FreightExtraction = z.infer<typeof FreightExtractionSchema>;
export type EmailType = (typeof EMAIL_TYPES)[number];
export type Mode = (typeof MODES)[number];
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/** Single-value fields that carry one evidence quote each. */
export const FREIGHT_FIELD_KEYS = [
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
  "gross_weight",
  "volume",
  "cargo_ready_date",
  "dangerous_goods",
  "dg_class",
  "reply_by",
] as const;
export type FreightFieldKey = (typeof FREIGHT_FIELD_KEYS)[number];

export const FREIGHT_FIELD_LABELS: Record<FreightFieldKey, string> = {
  email_type: "Email type",
  shipper_company: "Shipper",
  contact_name: "Contact name",
  contact_email: "Contact email",
  origin: "Origin",
  destination: "Destination",
  mode: "Mode",
  incoterm: "Incoterm",
  cargo_description: "Cargo",
  pieces: "Pieces",
  gross_weight: "Gross weight",
  volume: "Volume",
  cargo_ready_date: "Cargo ready",
  dangerous_goods: "Dangerous goods",
  dg_class: "DG class / UN no.",
  reply_by: "Reply by",
};

export const EMAIL_TYPE_LABELS: Record<EmailType, string> = {
  quote_request: "Quote request",
  existing_shipment: "Existing shipment",
  sales_pitch: "Sales pitch",
  newsletter: "Newsletter",
  phishing: "Phishing",
  job_application: "Job application",
  other: "Other",
};

export const MODE_LABELS: Record<Mode, string> = {
  air: "Air",
  sea_fcl: "Sea FCL",
  sea_lcl: "Sea LCL",
  road: "Road",
};

export const REQUIREMENT_LABELS: Record<RequirementKind, string> = {
  temperature_control: "Temperature control",
  insurance: "Insurance",
  customs_clearance: "Customs clearance",
  liftgate: "Liftgate",
  other: "Other",
};

const { $schema: _unused, ...generated } = z.toJSONSchema(FreightExtractionSchema, { target: "draft-7" }) as Record<string, unknown>;
export const FREIGHT_JSON_SCHEMA: Record<string, unknown> = generated;
