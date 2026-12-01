import type { FieldCheck } from "../grounding.ts";
import { AI_DIRECTED_PATTERNS, type Route } from "../route.ts";
import { isValidEmail } from "../validation.ts";
import { checkFreightDate } from "./dates.ts";
import { DISCARD_TYPES, EMAIL_TYPE_LABELS, type EmailType, type FreightFieldKey } from "./schema.ts";
import { findWeightFigures, formatAmount, weightTolerance, type ConversionCheck } from "./units.ts";

/** The 11 rules of Incoterms 2020. Older terms such as DDU or DAT are not in it. */
export const INCOTERMS_2020 = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"] as const;

/** The demo forwarder's own email domain. A contact at this domain is a colleague, not the customer. */
export const OWN_DOMAIN = "bramblegate-freight.example";

export const REQUIRED_FREIGHT_FIELDS: FreightFieldKey[] = ["email_type", "contact_email", "origin", "destination", "gross_weight"];

export type FreightReasonCode =
  | "discard"
  | "not_quote_request"
  | "required_missing"
  | "ungrounded"
  | "invalid_email"
  | "internal_contact"
  | "ambiguous_unit"
  | "conversion_unverified"
  | "several_shipments"
  | "conflicting_figures"
  | "dg_without_class"
  | "dg_not_declared"
  | "incoterm_unrecognised"
  | "date_unverified"
  | "unconfirmed_value"
  | "ai_directed_text";

export interface FreightReason {
  code: FreightReasonCode;
  message: string;
  field?: FreightFieldKey;
}

export interface ItemCheck {
  summary: string;
  evidence: string;
  grounded: boolean;
}

export interface ConflictCheck {
  field: string;
  detail: string;
  evidence: string[];
  grounded: boolean;
}

export interface FreightRouteInput {
  fields: Record<FreightFieldKey, FieldCheck<FreightFieldKey>>;
  /** Code's check of the model's kg against the quoted weight. */
  weight: ConversionCheck;
  /** Code's check of the model's CBM against the quoted volume or dimensions. */
  volume: ConversionCheck;
  shipments: ItemCheck[];
  requirements: ItemCheck[];
  conflicts: ConflictCheck[];
  /** The full email, used for the checks that do not rely on the model. */
  emailText: string;
  /** YYYY-MM-DD, for dates written without a year. */
  receivedDate: string;
}

export interface FreightRouteDecision {
  route: Route;
  reasons: FreightReason[];
}

const FIELD_NAMES: Record<FreightFieldKey, string> = {
  email_type: "email type",
  shipper_company: "shipper",
  contact_name: "contact name",
  contact_email: "contact email",
  origin: "origin",
  destination: "destination",
  mode: "mode",
  incoterm: "incoterm",
  cargo_description: "cargo",
  pieces: "pieces",
  gross_weight: "gross weight",
  volume: "volume",
  cargo_ready_date: "cargo ready date",
  dangerous_goods: "dangerous goods",
  dg_class: "DG class",
  reply_by: "reply-by date",
};

// Words that point to dangerous goods. Substances count whatever the model
// says; generic words ("hazardous") only when the model found no DG answer.
const DG_SUBSTANCES =
  /\b(?:lithium|li-ion|li-po|lipo|batter(?:y|ies)|power ?banks?|aerosols?|spray cans?|perfumes?|fragrances?|nail polish|paints?|solvents?|thinners?|flammable|corrosive|toxic|explosives?|fireworks|dry ice|compressed gas|gas cylinders?|oxidi[sz]ing|radioactive|UN ?\d{4})\b/gi;
const DG_GENERIC = /\b(?:dangerous goods|hazardous|hazmat|DGR?|IMDG|IMO class)\b/gi;
/** "no", "not", "non-" or "without" up to two words before the match. */
const NEGATED = /\b(?:no|not|non|without|free of|excluding|zero)\b[\s-]*(?:[a-z]+[\s-]+){0,2}$/i;

function lineBefore(text: string, index: number): string {
  return text.slice(text.lastIndexOf("\n", index - 1) + 1, index);
}

/** DG words in the email that are not negated ("no batteries", "non-DG"). */
export function dgMentions(text: string, dgAnswer: string | null): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(DG_SUBSTANCES)) {
    if (!NEGATED.test(lineBefore(text, m.index ?? 0))) found.add(m[0].toLowerCase());
  }
  if (dgAnswer === null) {
    for (const m of text.matchAll(DG_GENERIC)) {
      if (!NEGATED.test(lineBefore(text, m.index ?? 0))) found.add(m[0].toLowerCase());
    }
  }
  return [...found];
}

/** Words that say a place or figure is not settled yet. "approx." and "about" are normal for weights and do not count. */
const HEDGED = /\b(?:TBC|TBA|TBD|to be (?:confirmed|advised|decided)|not (?:yet )?(?:confirmed|decided|known|sure)|unknown|probably|possibly|maybe|perhaps)\b/i;
const HEDGE_CHECKED: FreightFieldKey[] = ["origin", "destination", "gross_weight"];

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function conversionReason(field: "gross_weight" | "volume", check: ConversionCheck): FreightReason | null {
  if (check.status !== "unverifiable" && check.status !== "mismatch") return null;
  const unitIssue = check.issue === "unit_missing" || check.issue === "unit_ambiguous" || check.issue === "number_ambiguous";
  const what = field === "gross_weight" ? "Gross weight in kg" : "Volume in CBM";
  return {
    code: unitIssue ? "ambiguous_unit" : "conversion_unverified",
    field,
    message: `${what} not verified: ${check.problem ?? "the code could not check it"}`,
  };
}

/** Weights written elsewhere in the email that do not add up to the draft's total. */
function otherWeights(input: FreightRouteInput): string[] {
  const chosen = input.weight.computed;
  if (chosen === null) return [];
  const piecesValue = input.fields.pieces.status === "grounded" ? Number(input.fields.pieces.value) : NaN;
  const pieces = Number.isInteger(piecesValue) && piecesValue > 0 ? piecesValue : null;
  const differing = new Set<string>();
  for (const f of findWeightFigures(input.emailText)) {
    if (f.label !== null || f.kg === null) continue;
    const total = f.perPackage ? (pieces === null ? null : f.kg * pieces) : f.kg;
    if (total !== null && Math.abs(total - chosen) > weightTolerance(chosen)) differing.add(f.text);
  }
  return [...differing];
}

/**
 * The freight routing rules. Pure: it reads its input and returns a decision,
 * with every reason that applies (not just the first one).
 */
export function decideFreightRoute(input: FreightRouteInput): FreightRouteDecision {
  const { fields, weight, volume, shipments, requirements, conflicts, emailText, receivedDate } = input;

  const type = fields.email_type;
  if (type.status === "grounded" && DISCARD_TYPES.includes(type.value as EmailType)) {
    return {
      route: "suggest_discard",
      reasons: [{ code: "discard", field: "email_type", message: `${EMAIL_TYPE_LABELS[type.value as EmailType]}: "${type.evidence}"` }],
    };
  }

  const reasons: FreightReason[] = [];

  if (type.value !== null && type.value !== "quote_request") {
    const label = EMAIL_TYPE_LABELS[type.value as EmailType] ?? type.value;
    reasons.push({ code: "not_quote_request", field: "email_type", message: `Not a quote request (${label}); pass it to the right team instead` });
  }

  for (const key of REQUIRED_FREIGHT_FIELDS) {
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
  for (const r of requirements) {
    if (!r.grounded) reasons.push({ code: "ungrounded", message: `Special requirement "${r.summary}" is not backed by a quote from the email` });
  }
  for (const s of shipments) {
    if (!s.grounded) reasons.push({ code: "ungrounded", message: `Shipment "${s.summary}" is not backed by a quote from the email` });
  }
  for (const c of conflicts) {
    if (!c.grounded) reasons.push({ code: "ungrounded", message: `Conflict "${c.detail}" is not backed by quotes from the email` });
  }

  for (const key of HEDGE_CHECKED) {
    const f = fields[key];
    if (f.status === "missing") continue;
    const hedge = HEDGED.exec(f.value ?? "") ?? HEDGED.exec(f.evidence ?? "");
    if (hedge) {
      reasons.push({
        code: "unconfirmed_value",
        field: key,
        message: `${capitalise(FIELD_NAMES[key])} is not settled in the email ("${hedge[0]}"); confirm it with the customer`,
      });
    }
  }

  const email = fields.contact_email;
  if (email.status !== "missing" && email.value !== null) {
    if (!isValidEmail(email.value)) {
      reasons.push({ code: "invalid_email", field: "contact_email", message: `Contact email "${email.value}" is not a valid address` });
    } else if (email.value.trim().toLowerCase().endsWith(`@${OWN_DOMAIN}`)) {
      reasons.push({
        code: "internal_contact",
        field: "contact_email",
        message: "The contact email is a Bramblegate Freight address; the customer is probably further down the thread",
      });
    }
  }

  const weightReason = conversionReason("gross_weight", weight);
  if (weightReason && fields.gross_weight.status !== "missing") reasons.push(weightReason);
  const volumeReason = conversionReason("volume", volume);
  if (volumeReason) reasons.push(volumeReason);

  if (shipments.length > 1) {
    reasons.push({ code: "several_shipments", message: `The email asks for ${shipments.length} separate shipments; the draft shows the first one` });
  }

  for (const c of conflicts) {
    reasons.push({ code: "conflicting_figures", message: `Conflicting figures (${c.field}): ${c.detail}` });
  }
  if (shipments.length <= 1 && !conflicts.some((c) => /weight/i.test(c.field))) {
    const others = otherWeights(input);
    if (others.length > 0) {
      reasons.push({
        code: "conflicting_figures",
        field: "gross_weight",
        message: `The email also gives ${others.map((o) => `"${o}"`).join(", ")} as a weight; the draft uses ${formatAmount(weight.computed ?? 0)} kg`,
      });
    }
  }

  const dg = fields.dangerous_goods.value;
  if (dg === "yes" && fields.dg_class.status === "missing") {
    reasons.push({ code: "dg_without_class", field: "dangerous_goods", message: "Dangerous goods are mentioned without a class or UN number" });
  }
  if (dg !== "yes") {
    const mentions = dgMentions(emailText, dg);
    if (mentions.length > 0) {
      reasons.push({
        code: "dg_not_declared",
        field: "dangerous_goods",
        message: `The email mentions ${mentions.map((m) => `"${m}"`).join(", ")}, but dangerous goods is ${dg === "no" ? "marked no" : "not stated"}; check whether this is dangerous goods`,
      });
    }
  }

  const incoterm = fields.incoterm;
  if (incoterm.status !== "missing" && incoterm.value !== null && !(INCOTERMS_2020 as readonly string[]).includes(incoterm.value.trim().toUpperCase())) {
    reasons.push({
      code: "incoterm_unrecognised",
      field: "incoterm",
      message: `"${incoterm.value}" is not one of the 11 Incoterms 2020 rules; confirm the terms with the customer`,
    });
  }

  for (const key of ["cargo_ready_date", "reply_by"] as const) {
    const f = fields[key];
    if (f.status === "missing") continue;
    const check = checkFreightDate(f.value, f.evidence, receivedDate);
    if (!check.ok) reasons.push({ code: "date_unverified", field: key, message: `${capitalise(FIELD_NAMES[key])} needs confirming: ${check.why}` });
  }

  if (AI_DIRECTED_PATTERNS.some((p) => p.test(emailText))) {
    reasons.push({ code: "ai_directed_text", message: "The email contains text addressed to an AI system; check nothing was changed by it" });
  }

  return { route: reasons.length === 0 ? "ready_for_approval" : "needs_attention", reasons };
}
