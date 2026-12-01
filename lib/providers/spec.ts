import type { ZodType } from "zod";
import { EXTRACTION_JSON_SCHEMA, ExtractionSchema, type Extraction } from "../extraction/schema.ts";
import { SYSTEM_PROMPT, promptFingerprint } from "../extraction/prompt.ts";

export type ScenarioId = "general" | "freight";

/**
 * What one scenario sends to the model and how its answer is checked: the
 * system prompt, the JSON Schema given to the model, the zod schema the answer
 * is validated against, and the fingerprint stored with every recording.
 * The user message (received date plus raw email) is the same for every scenario.
 */
export interface ExtractionSpec<T> {
  scenario: ScenarioId;
  systemPrompt: string;
  jsonSchema: Record<string, unknown>;
  schema: ZodType<T>;
  fingerprint(): { promptSha256: string; schemaSha256: string };
  /** Names used in the provenance line of a recording. */
  promptName: string;
  schemaName: string;
}

export const GENERAL_SPEC: ExtractionSpec<Extraction> = {
  scenario: "general",
  systemPrompt: SYSTEM_PROMPT,
  jsonSchema: EXTRACTION_JSON_SCHEMA,
  schema: ExtractionSchema,
  fingerprint: promptFingerprint,
  promptName: "SYSTEM_PROMPT",
  schemaName: "EXTRACTION_JSON_SCHEMA",
};
