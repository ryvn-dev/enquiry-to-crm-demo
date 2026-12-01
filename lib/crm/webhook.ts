import { createHmac } from "node:crypto";
import type { CrmAdapter, CrmRecord, WriteResult } from "./types.ts";

export interface WebhookOptions {
  url: string;
  /** If set, the body is signed with HMAC-SHA256 and sent as X-Signature: sha256=<hex>. */
  secret?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Sends each approved record as JSON to any URL that accepts a POST
 * (an automation tool, an internal service, a CRM's inbound webhook).
 * The record id is sent as Idempotency-Key so a receiver can ignore repeats.
 */
export class WebhookAdapter implements CrmAdapter {
  readonly id = "webhook";
  readonly label = "Webhook";
  private readonly options: Required<Omit<WebhookOptions, "secret">> & { secret?: string };

  constructor(options: WebhookOptions) {
    const parsed = new URL(options.url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Webhook URL must start with http:// or https://");
    }
    this.options = { timeoutMs: 10_000, fetchImpl: fetch, ...options };
  }

  async write(record: CrmRecord): Promise<WriteResult> {
    const body = JSON.stringify({ event: "crm.record.approved", record });
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "idempotency-key": record.id,
    };
    if (this.options.secret) {
      headers["x-signature"] = `sha256=${createHmac("sha256", this.options.secret).update(body).digest("hex")}`;
    }
    try {
      const response = await this.options.fetchImpl(this.options.url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
      if (!response.ok) {
        return { destination: this.id, ok: false, detail: `Webhook answered HTTP ${response.status}` };
      }
      return { destination: this.id, ok: true, detail: `Webhook answered HTTP ${response.status}` };
    } catch (error) {
      const e = error as Error;
      const reason = e.name === "TimeoutError" ? `no answer within ${this.options.timeoutMs} ms` : e.message;
      return { destination: this.id, ok: false, detail: `Webhook failed: ${reason}` };
    }
  }
}
