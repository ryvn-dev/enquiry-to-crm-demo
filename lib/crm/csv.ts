import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { CrmAdapter, CrmRecord, WriteResult } from "./types.ts";

export const CSV_COLUMNS: (keyof CrmRecord)[] = [
  "id",
  "enquiryId",
  "approvedAt",
  "approvedBy",
  "contactName",
  "company",
  "email",
  "phone",
  "request",
  "requestedDate",
  "budget",
  "urgency",
  "language",
  "enquiryType",
];

/**
 * One CSV cell. Quotes per RFC 4180. Cells that a spreadsheet would run as a
 * formula (starting with =, @, tab or carriage return, or + / - followed by
 * something other than a phone-style number) get a leading apostrophe.
 */
export function csvCell(value: string | null): string {
  if (value === null) return "";
  let v = value;
  const formulaLike = /^[=@\t\r]/.test(v) || (/^[+-]/.test(v) && !/^[+-][\d\s().-]*$/.test(v));
  if (formulaLike) v = `'${v}`;
  if (/[",\r\n]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function csvRow(record: CrmRecord): string {
  return CSV_COLUMNS.map((c) => csvCell(record[c] as string | null)).join(",");
}

export function recordsToCsv(records: CrmRecord[]): string {
  return [CSV_COLUMNS.join(","), ...records.map(csvRow)].join("\r\n") + "\r\n";
}

/** Appends each approved record to a CSV file, writing the header first if the file is new. */
export class CsvFileAdapter implements CrmAdapter {
  readonly id = "csv";
  readonly label = "CSV file";
  readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async write(record: CrmRecord): Promise<WriteResult> {
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      if (!existsSync(this.file)) appendFileSync(this.file, CSV_COLUMNS.join(",") + "\r\n");
      appendFileSync(this.file, csvRow(record) + "\r\n");
      return { destination: this.id, ok: true, detail: `Appended to ${path.basename(this.file)}` };
    } catch (error) {
      return { destination: this.id, ok: false, detail: `Could not write CSV: ${(error as Error).message}` };
    }
  }
}
