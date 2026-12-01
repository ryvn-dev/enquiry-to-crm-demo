import path from "node:path";
import { dataDir } from "../paths.ts";
import { CsvFileAdapter } from "./csv.ts";
import { LocalStoreAdapter } from "./local-store-adapter.ts";
import { JsonStore } from "./store.ts";
import type { CrmAdapter } from "./types.ts";
import { WebhookAdapter } from "./webhook.ts";

const stores = new Map<string, JsonStore>();

/** One JsonStore instance per file, so every write in the process goes through one queue. */
export function getStore(file: string = path.join(dataDir(), "store.json")): JsonStore {
  let store = stores.get(file);
  if (!store) {
    store = new JsonStore(file);
    stores.set(file, store);
  }
  return store;
}

export function csvExportFile(): string {
  return path.join(dataDir(), "exports", "crm-records.csv");
}

/**
 * Where approved records go. The local store is always first: it is the
 * demo's CRM and the Records screen reads from it. Extra destinations are
 * switched on with environment variables:
 *   CRM_DESTINATIONS=csv,webhook
 *   WEBHOOK_URL=https://...        (required for webhook)
 *   WEBHOOK_SECRET=...             (optional, signs the body)
 */
export function getDestinations(store: JsonStore = getStore(), env: Record<string, string | undefined> = process.env): CrmAdapter[] {
  const adapters: CrmAdapter[] = [new LocalStoreAdapter(store)];
  const wanted = new Set((env.CRM_DESTINATIONS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (wanted.has("csv")) adapters.push(new CsvFileAdapter(csvExportFile()));
  if (wanted.has("webhook")) {
    if (!env.WEBHOOK_URL) throw new Error("CRM_DESTINATIONS includes webhook but WEBHOOK_URL is not set");
    adapters.push(new WebhookAdapter({ url: env.WEBHOOK_URL, secret: env.WEBHOOK_SECRET || undefined }));
  }
  return adapters;
}
