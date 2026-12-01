import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { EmailMessage } from "../emails.ts";
import type { Extraction } from "../extraction/schema.ts";
import { buildUserMessage, sha256 } from "../extraction/prompt.ts";
import { GENERAL_SPEC, type ExtractionSpec } from "./spec.ts";
import type { ExtractionProvider, ExtractionResult } from "./types.ts";

const CacheEntrySchema = z.object({
  fingerprint: z.object({ prompt_sha256: z.string(), schema_sha256: z.string(), user_message_sha256: z.string() }),
  result: z.object({ extraction: z.unknown(), model: z.string(), producedAt: z.string(), how: z.string() }),
});

/**
 * Wraps the live provider so each email is sent to the API once. The answer is
 * kept on disk with the same fingerprint the recordings use, so a changed
 * prompt, schema or email text causes a fresh call instead of a stale answer.
 */
export class CachingProvider<T = Extraction> implements ExtractionProvider<T> {
  readonly mode: ExtractionProvider["mode"];
  private readonly inner: ExtractionProvider<T>;
  private readonly dir: string;
  private readonly spec: ExtractionSpec<T>;
  private readonly inFlight = new Map<string, Promise<ExtractionResult<T>>>();

  constructor(inner: ExtractionProvider<T>, dir: string, spec?: ExtractionSpec<T>) {
    this.inner = inner;
    this.mode = inner.mode;
    this.dir = dir;
    this.spec = spec ?? (GENERAL_SPEC as unknown as ExtractionSpec<T>);
  }

  private fingerprint(email: EmailMessage) {
    const p = this.spec.fingerprint();
    return { prompt_sha256: p.promptSha256, schema_sha256: p.schemaSha256, user_message_sha256: sha256(buildUserMessage(email)) };
  }

  /** The cached answer for this email, or null if it has not been processed with the current prompt. */
  peek(email: EmailMessage): ExtractionResult<T> | null {
    const file = path.join(this.dir, `${email.id}.json`);
    if (!existsSync(file)) return null;
    const parsed = CacheEntrySchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (!parsed.success) return null;
    const want = this.fingerprint(email);
    const got = parsed.data.fingerprint;
    if (got.prompt_sha256 !== want.prompt_sha256 || got.schema_sha256 !== want.schema_sha256 || got.user_message_sha256 !== want.user_message_sha256) {
      return null;
    }
    const extraction = this.spec.schema.safeParse(parsed.data.result.extraction);
    if (!extraction.success) return null;
    return { ...parsed.data.result, extraction: extraction.data };
  }

  extract(email: EmailMessage): Promise<ExtractionResult<T>> {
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
