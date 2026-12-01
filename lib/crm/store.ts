import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AuditEntry, CrmRecord, Decision } from "./types.ts";

export interface StoreData {
  records: CrmRecord[];
  audit: AuditEntry[];
  decisions: Record<string, Decision>;
}

const EMPTY: StoreData = { records: [], audit: [], decisions: {} };

/**
 * A small JSON file store. Writes go to a temporary file that is then renamed
 * over the real one, so a crash mid-write cannot leave a half-written file.
 * Updates are serialised through one promise chain per store file.
 */
export class JsonStore {
  readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.file = file;
  }

  read(): StoreData {
    if (!existsSync(this.file)) return structuredClone(EMPTY);
    const data = JSON.parse(readFileSync(this.file, "utf8")) as Partial<StoreData>;
    return { records: data.records ?? [], audit: data.audit ?? [], decisions: data.decisions ?? {} };
  }

  /** Runs fn on the current data and saves what it returns. Calls never overlap. */
  update<T>(fn: (data: StoreData) => { data: StoreData; result: T }): Promise<T> {
    const run = this.queue.then(() => {
      const { data, result } = fn(this.read());
      mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
      renameSync(tmp, this.file);
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
