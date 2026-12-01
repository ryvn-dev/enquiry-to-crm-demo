import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { EmailMessage } from "../emails.ts";
import { ExtractionSchema } from "../extraction/schema.ts";
import { buildUserMessage, promptFingerprint, sha256 } from "../extraction/prompt.ts";
import type { ExtractionProvider, ExtractionResult } from "./types.ts";

const CacheEntrySchema = z.object({
  fingerprint: z.object({ prompt_sha256: z.string(), schema_sha256: z.string(), user_message_sha256: z.string() }),
  result: z.object({ extraction: ExtractionSchema, model: z.string(), producedAt: z.string(), how: z.string() }),
});

/**
 * Wraps the live provider so each email is sent to the API once. The answer is
 * kept on disk with the same fingerprint the recordings use, so a changed
 * prompt, schema or email text causes a fresh call instead of a stale answer.
 */
export class CachingProvider implements ExtractionProvider {
  readonly mode: ExtractionProvider["mode"];
  private readonly inner: ExtractionProvider;
  private readonly dir: string;
  private readonly inFlight = new Map<string, Promise<ExtractionResult>>();

  constructor(inner: ExtractionProvider, dir: string) {
    this.inner = inner;
    this.mode = inner.mode;
    this.dir = dir;
  }

  private fingerprint(email: EmailMessage) {
    const p = promptFingerprint();
    return { prompt_sha256: p.promptSha256, schema_sha256: p.schemaSha256, user_message_sha256: sha256(buildUserMessage(email)) };
  }

  /** The cached answer for this email, or null if it has not been processed with the current prompt. */
  peek(email: EmailMessage): ExtractionResult | null {
    const file = path.join(this.dir, `${email.id}.json`);
    if (!existsSync(file)) return null;
    const parsed = CacheEntrySchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (!parsed.success) return null;
    const want = this.fingerprint(email);
    const got = parsed.data.fingerprint;
    if (got.prompt_sha256 !== want.prompt_sha256 || got.schema_sha256 !== want.schema_sha256 || got.user_message_sha256 !== want.user_message_sha256) {
      return null;
    }
    return parsed.data.result;
  }

  extract(email: EmailMessage): Promise<ExtractionResult> {
    const hit = this.peek(email);
    if (hit) return Promise.resolve(hit);
    const pending = this.inFlight.get(email.id);
    if (pending) return pending;
    const run = this.inner
      .extract(email)
      .then((result) => {
        mkdirSync(this.dir, { recursive: true });
        const file = path.join(this.dir, `${email.id}.json`);
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify({ fingerprint: this.fingerprint(email), result }, null, 2) + "\n");
        renameSync(tmp, file);
        return result;
      })
      .finally(() => this.inFlight.delete(email.id));
    this.inFlight.set(email.id, run);
    return run;
  }
}
