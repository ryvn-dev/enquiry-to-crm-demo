import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { EmailMessage } from "../emails.ts";
import { ExtractionSchema } from "../extraction/schema.ts";
import { buildUserMessage, promptFingerprint, sha256 } from "../extraction/prompt.ts";
import { projectRoot } from "../paths.ts";
import { RecordingSchema } from "./recording.ts";
import { ExtractionError, type ExtractionProvider, type ExtractionResult } from "./types.ts";

export function recordingsDir(): string {
  return path.join(projectRoot(), "recordings");
}

export interface RecordingsSummary {
  count: number;
  models: string[];
  firstAt: string | null;
  lastAt: string | null;
}

/** What the replay banner says about the recordings: how many, which model, when. */
export function recordingsSummary(dir: string = recordingsDir()): RecordingsSummary {
  // The folder is read at request time; tell the bundler not to trace it.
  const files = existsSync(/*turbopackIgnore: true*/ dir) ? readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => /^[a-z0-9-]+\.json$/.test(f)) : [];
  const models = new Set<string>();
  const times: string[] = [];
  for (const f of files) {
    const parsed = RecordingSchema.safeParse(JSON.parse(readFileSync(path.join(dir, f), "utf8")));
    if (!parsed.success) continue;
    for (const m of parsed.data.produced.models_reported) models.add(m);
    times.push(parsed.data.produced.at);
  }
  times.sort();
  return { count: times.length, models: [...models].sort(), firstAt: times[0] ?? null, lastAt: times.at(-1) ?? null };
}

/**
 * Serves recorded model outputs. A recording is used only if it was produced
 * with the same system prompt, schema and user message as the current code;
 * otherwise it is reported as stale instead of being shown as if it were current.
 */
export class ReplayProvider implements ExtractionProvider {
  readonly mode = "replay" as const;
  private readonly dir: string;

  constructor(dir: string = recordingsDir()) {
    this.dir = dir;
  }

  async extract(email: EmailMessage): Promise<ExtractionResult> {
    const file = path.join(this.dir, `${email.id}.json`);
    if (!existsSync(file)) {
      throw new ExtractionError("recording_missing", `No recorded model output for ${email.id}`);
    }
    const recording = RecordingSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const current = promptFingerprint();
    const stale: string[] = [];
    if (recording.fingerprint.prompt_sha256 !== current.promptSha256) stale.push("system prompt");
    if (recording.fingerprint.schema_sha256 !== current.schemaSha256) stale.push("schema");
    if (recording.fingerprint.user_message_sha256 !== sha256(buildUserMessage(email))) stale.push("email text");
    if (stale.length > 0) {
      throw new ExtractionError("recording_stale", `Recording for ${email.id} was made with a different ${stale.join(", ")}; re-record it`);
    }
    const parsed = ExtractionSchema.safeParse(recording.output);
    if (!parsed.success) {
      throw new ExtractionError("invalid_output", `Recorded output for ${email.id} does not match the schema: ${parsed.error.message}`);
    }
    return {
      extraction: parsed.data,
      model: recording.produced.models_reported[0] ?? recording.produced.model_requested,
      producedAt: recording.produced.at,
      how: recording.produced.how,
    };
  }
}
