import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AuditEntry, CrmRecord, Decision } from "./types.ts";

/** What a store file holds. The general scenario stores CrmRecord and AuditEntry; freight has its own types. */
export interface StoreShape<R, A> {
  records: R[];
  audit: A[];
  decisions: Record<string, Decision>;
}

export type StoreData = StoreShape<CrmRecord, AuditEntry>;

/**
 * A small JSON file store. Writes go to a temporary file that is then renamed
 * over the real one, so a crash mid-write cannot leave a half-written file.
 * Updates are serialised through one promise chain per store file.
 */
export class JsonStore<R = CrmRecord, A = AuditEntry> {
  readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.file = file;
  }

  read(): StoreShape<R, A> {
    if (!existsSync(this.file)) return { records: [], audit: [], decisions: {} };
    const data = JSON.parse(readFileSync(this.file, "utf8")) as Partial<StoreShape<R, A>>;
    return { records: data.records ?? [], audit: data.audit ?? [], decisions: data.decisions ?? {} };
  }

  /** Runs fn on the current data and saves what it returns. Calls never overlap. */
  update<T>(fn: (data: StoreShape<R, A>) => { data: StoreShape<R, A>; result: T }): Promise<T> {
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
