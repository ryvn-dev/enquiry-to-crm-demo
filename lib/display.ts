import type { EnquiryType } from "./extraction/schema.ts";

export const ENQUIRY_TYPE_LABELS: Record<EnquiryType, string> = {
  new_business: "New business",
  support: "Support",
  complaint: "Complaint",
  spam: "Spam",
  other: "Other",
};

export const URGENCY_LABELS: Record<string, string> = { high: "High", normal: "Normal", low: "Low" };

/** "Dana Whitlock <dana@x.example>" -> "Dana Whitlock"; a bare address is returned as is. */
export function senderName(from: string): string {
  const m = /^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/.exec(from);
  return m ? m[1] : from.trim();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Fixed UTC formatting so server and browser always agree. "23 Nov, 09:14". */
export function shortDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "1 Dec 2026, 06:53 UTC" */
export function longDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** First line of the body that is not a greeting, cut to length, for the inbox preview. */
export function preview(body: string, length = 140): string {
  const lines = body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(hi|hello|hey|dear|hola)\b.{0,40}[,!]?$/i.test(l));
  const text = (lines[0] ?? "").replace(/\s+/g, " ");
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}

export function reviewerName(): string {
  return process.env.REVIEWER_NAME?.trim() || "Demo reviewer";
}
