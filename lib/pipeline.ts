import type { EmailMessage } from "./emails.ts";
import { FIELD_KEYS, type Extraction, type FieldKey } from "./extraction/schema.ts";
import { checkField, quoteOccursIn, type FieldCheck } from "./grounding.ts";
import { decideRoute, type RouteDecision } from "./route.ts";
import { ExtractionError, type ExtractionProvider, type ProviderMode } from "./providers/types.ts";

export interface RequestCheck {
  summary: string;
  evidence: string;
  grounded: boolean;
}

export interface Analysis {
  fields: Record<FieldKey, FieldCheck>;
  requests: RequestCheck[];
  decision: RouteDecision;
}

export interface ProcessedEnquiry extends Analysis {
  email: EmailMessage;
  extraction: Extraction;
  source: { mode: ProviderMode; model: string; producedAt: string; how: string };
}

export type PipelineOutcome =
  | { ok: true; enquiry: ProcessedEnquiry }
  | { ok: false; email: EmailMessage; error: { kind: string; message: string } };

/** Deterministic part of the pipeline: evidence checks and routing. No model involved. */
export function analyse(email: EmailMessage, extraction: Extraction): Analysis {
  const fields = {} as Record<FieldKey, FieldCheck>;
  for (const key of FIELD_KEYS) {
    const f = extraction[key];
    fields[key] = checkField(key, f.value, f.evidence, email.raw);
  }
  const requests = extraction.separate_requests.map((r) => ({
    summary: r.summary,
    evidence: r.evidence,
    grounded: quoteOccursIn(r.evidence, email.raw),
  }));
  const decision = decideRoute({ fields, requests, emailText: email.raw });
  return { fields, requests, decision };
}

export async function processEmail(email: EmailMessage, provider: ExtractionProvider): Promise<PipelineOutcome> {
  try {
    const result = await provider.extract(email);
    return {
      ok: true,
      enquiry: {
        email,
        extraction: result.extraction,
        source: { mode: provider.mode, model: result.model, producedAt: result.producedAt, how: result.how },
        ...analyse(email, result.extraction),
      },
    };
  } catch (error) {
    if (error instanceof ExtractionError) {
      return { ok: false, email, error: { kind: error.kind, message: error.message } };
    }
    throw error;
  }
}
