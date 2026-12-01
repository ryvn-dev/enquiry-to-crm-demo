import type { EmailMessage } from "../emails.ts";
import { quoteOccursIn, type FieldCheck } from "../grounding.ts";
import { ExtractionError, type ExtractionProvider, type ProviderMode } from "../providers/types.ts";
import { checkFreightField } from "./checks.ts";
import { decideFreightRoute, type ConflictCheck, type FreightRouteDecision, type ItemCheck } from "./route.ts";
import { FREIGHT_FIELD_KEYS, type FreightExtraction, type FreightFieldKey, type RequirementKind } from "./schema.ts";
import { checkVolume, checkWeight, type ConversionCheck } from "./units.ts";

export interface RequirementCheck extends ItemCheck {
  kind: RequirementKind;
}

export interface FreightAnalysis {
  fields: Record<FreightFieldKey, FieldCheck<FreightFieldKey>>;
  /** The code's own check of the model's kg against the quoted weight. */
  weight: ConversionCheck;
  /** The code's own check of the model's CBM against the quoted volume or dimensions. */
  volume: ConversionCheck;
  shipments: ItemCheck[];
  requirements: RequirementCheck[];
  conflicts: ConflictCheck[];
  decision: FreightRouteDecision;
}

export interface ProcessedFreight extends FreightAnalysis {
  email: EmailMessage;
  extraction: FreightExtraction;
  source: { mode: ProviderMode; model: string; producedAt: string; how: string };
}

export type FreightOutcome =
  | { ok: true; enquiry: ProcessedFreight }
  | { ok: false; email: EmailMessage; error: { kind: string; message: string } };

/** Deterministic part of the freight pipeline: evidence checks, unit checks and routing. No model involved. */
export function analyseFreight(email: EmailMessage, x: FreightExtraction): FreightAnalysis {
  const fields = {} as Record<FreightFieldKey, FieldCheck<FreightFieldKey>>;
  for (const key of FREIGHT_FIELD_KEYS) {
    const f = x[key];
    fields[key] = checkFreightField(key, f.value === null ? null : String(f.value), f.evidence, email.raw);
  }
  // A package count is only used for arithmetic once it is backed by the email.
  const pieces = fields.pieces.status === "grounded" ? x.pieces.value : null;
  const weight = checkWeight(x.gross_weight.value, x.gross_weight.kg, pieces);
  const volume = checkVolume(x.volume.value, x.volume.cbm, pieces);
  const shipments = x.shipments.map((s) => ({ summary: s.summary, evidence: s.evidence, grounded: quoteOccursIn(s.evidence, email.raw) }));
  const requirements = x.special_requirements.map((r) => ({
    kind: r.kind,
    summary: r.detail,
    evidence: r.evidence,
    grounded: quoteOccursIn(r.evidence, email.raw),
  }));
  const conflicts = x.conflicts.map((c) => ({
    field: c.field,
    detail: c.detail,
    evidence: c.evidence,
    grounded: c.evidence.length > 0 && c.evidence.every((q) => quoteOccursIn(q, email.raw)),
  }));
  const decision = decideFreightRoute({
    fields,
    weight,
    volume,
    shipments,
    requirements,
    conflicts,
    emailText: email.raw,
    receivedDate: email.receivedDate,
  });
  return { fields, weight, volume, shipments, requirements, conflicts, decision };
}

export async function processFreightEmail(email: EmailMessage, provider: ExtractionProvider<FreightExtraction>): Promise<FreightOutcome> {
  try {
    const result = await provider.extract(email);
    return {
      ok: true,
      enquiry: {
        email,
        extraction: result.extraction,
        source: { mode: provider.mode, model: result.model, producedAt: result.producedAt, how: result.how },
        ...analyseFreight(email, result.extraction),
      },
    };
  } catch (error) {
    if (error instanceof ExtractionError) {
      return { ok: false, email, error: { kind: error.kind, message: error.message } };
    }
    throw error;
  }
}
