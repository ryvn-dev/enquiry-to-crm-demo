import type { JsonStore } from "./store.ts";
import type { CrmAdapter, CrmRecord, WriteResult } from "./types.ts";

/** The demo's CRM: approved records saved in the local JSON store. */
export class LocalStoreAdapter implements CrmAdapter {
  readonly id = "local";
  readonly label = "Local CRM store";
  private readonly store: JsonStore;

  constructor(store: JsonStore) {
    this.store = store;
  }

  write(record: CrmRecord): Promise<WriteResult> {
    return this.store.update<WriteResult>((data) => {
      if (data.records.some((r) => r.enquiryId === record.enquiryId)) {
        return { data, result: { destination: this.id, ok: false, detail: `A record for ${record.enquiryId} already exists` } };
      }
      return {
        data: { ...data, records: [...data.records, record] },
        result: { destination: this.id, ok: true, detail: `Saved as ${record.id}` },
      };
    });
  }
}
