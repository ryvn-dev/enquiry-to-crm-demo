import type { ExtractionSpec } from "../providers/spec.ts";
import { FREIGHT_SYSTEM_PROMPT, freightPromptFingerprint } from "./prompt.ts";
import { FREIGHT_JSON_SCHEMA, FreightExtractionSchema, type FreightExtraction } from "./schema.ts";

export const FREIGHT_SPEC: ExtractionSpec<FreightExtraction> = {
  scenario: "freight",
  systemPrompt: FREIGHT_SYSTEM_PROMPT,
  jsonSchema: FREIGHT_JSON_SCHEMA,
  schema: FreightExtractionSchema,
  fingerprint: freightPromptFingerprint,
  promptName: "FREIGHT_SYSTEM_PROMPT",
  schemaName: "FREIGHT_JSON_SCHEMA",
};
