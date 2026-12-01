import { z } from "zod";

// Shape of a file in recordings/. Each file is one real model output for one
// sample email, with enough provenance to check it against the current code.
export const RecordingSchema = z.object({
  email_id: z.string(),
  produced: z.object({
    how: z.string(),
    tool: z.string(),
    tool_version: z.string(),
    model_requested: z.string(),
    models_reported: z.array(z.string()),
    effort: z.string(),
    at: z.string(),
    duration_ms: z.number().optional(),
    usage: z.record(z.string(), z.unknown()).optional(),
  }),
  fingerprint: z.object({
    prompt_sha256: z.string(),
    schema_sha256: z.string(),
    user_message_sha256: z.string(),
  }),
  output: z.unknown(),
});

export type Recording = z.infer<typeof RecordingSchema>;
