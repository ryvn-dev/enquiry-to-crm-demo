import type { EmailMessage } from "../emails.ts";
import type { Extraction } from "../extraction/schema.ts";

export type ProviderMode = "replay" | "live";

export interface ExtractionResult {
  extraction: Extraction;
  /** Model id that produced the output. */
  model: string;
  /** ISO timestamp of when the output was produced. */
  producedAt: string;
  /** One line on how the output was produced, shown in the UI. */
  how: string;
}

export interface ExtractionProvider {
  mode: ProviderMode;
  extract(email: EmailMessage): Promise<ExtractionResult>;
}

export class ExtractionError extends Error {
  readonly kind: "recording_missing" | "recording_stale" | "invalid_output" | "refused" | "api_error" | "truncated";
  constructor(kind: ExtractionError["kind"], message: string) {
    super(message);
    this.name = "ExtractionError";
    this.kind = kind;
  }
}
