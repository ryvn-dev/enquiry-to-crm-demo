import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { projectRoot } from "./paths.ts";

export interface EmailMessage {
  id: string;
  /** Full message text as received: headers, blank line, body. The model sees exactly this. */
  raw: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  /** YYYY-MM-DD in UTC, from the Date header. */
  receivedDate: string;
  body: string;
}

export function parseEmail(id: string, raw: string): EmailMessage {
  const text = raw.replace(/\r\n/g, "\n");
  const split = text.indexOf("\n\n");
  if (split === -1) throw new Error(`Email ${id}: no blank line between headers and body`);
  const headerBlock = text.slice(0, split);
  const body = text.slice(split + 2);
  const headers: Record<string, string> = {};
  for (const line of headerBlock.split("\n")) {
    const colon = line.indexOf(":");
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  for (const required of ["from", "to", "subject", "date"]) {
    if (!headers[required]) throw new Error(`Email ${id}: missing ${required} header`);
  }
  const parsed = new Date(headers.date);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Email ${id}: unreadable Date header`);
  return {
    id,
    raw: text,
    from: headers.from,
    to: headers.to,
    subject: headers.subject,
    date: headers.date,
    receivedDate: parsed.toISOString().slice(0, 10),
    body,
  };
}

export function samplesDir(): string {
  return path.join(projectRoot(), "samples");
}

/** Every .eml file in a folder, sorted by file name. */
export function loadEmailsIn(dir: string): EmailMessage[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".eml"))
    .sort()
    .map((f) => parseEmail(f.replace(/\.eml$/, ""), readFileSync(path.join(dir, f), "utf8")));
}

export function loadSampleEmails(): EmailMessage[] {
  return loadEmailsIn(path.join(samplesDir(), "emails"));
}

export function loadSampleEmail(id: string): EmailMessage | undefined {
  if (!/^[a-z0-9-]+$/.test(id)) return undefined;
  return loadSampleEmails().find((e) => e.id === id);
}

/** The freight quote request samples (samples/freight/emails). */
export function loadFreightEmails(): EmailMessage[] {
  return loadEmailsIn(path.join(samplesDir(), "freight", "emails"));
}

export function loadFreightEmail(id: string): EmailMessage | undefined {
  if (!/^[a-z0-9-]+$/.test(id)) return undefined;
  return loadFreightEmails().find((e) => e.id === id);
}
