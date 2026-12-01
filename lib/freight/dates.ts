// Checks a cargo-ready or reply-by date without trusting the model.
// A date is accepted in one of two forms:
//   - a calendar date (YYYY-MM-DD) that the code finds written in the quote,
//     with the year worked out the same way the prompt asks for, and any
//     weekday in the quote matching it;
//   - the words used in the email, kept as written ("ASAP", "next Tuesday").
// A numeric date that reads two ways ("03/12") is always flagged.

export interface FreightDateCheck {
  ok: boolean;
  why?: string;
}

const MONTH = String.raw`jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?`;
const DAY_MONTH = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH})\b\.?(?:,?\s+(\d{4})\b)?`, "gi");
const MONTH_DAY = new RegExp(String.raw`\b(${MONTH})\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b)?`, "gi");
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const NUMERIC = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/g;
const WEEKDAY = /\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/gi;

const MONTH_INDEX = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface Written {
  text: string;
  year: number | null;
  month: number;
  day: number;
}

function monthNumber(name: string): number {
  return MONTH_INDEX.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

function isRealDate(y: number, m: number, d: number): boolean {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The year a date without a year refers to: the next such date on or after the received date. */
function resolveYear(month: number, day: number, receivedDate: string): number {
  const [ry, rm, rd] = receivedDate.split("-").map(Number);
  const received = Date.UTC(ry, rm - 1, rd);
  return Date.UTC(ry, month - 1, day) >= received ? ry : ry + 1;
}

function writtenDates(quote: string): Written[] {
  const found: Written[] = [];
  for (const m of quote.matchAll(ISO)) found.push({ text: m[0], year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) });
  for (const m of quote.matchAll(DAY_MONTH)) found.push({ text: m[0], year: m[3] ? Number(m[3]) : null, month: monthNumber(m[2]), day: Number(m[1]) });
  for (const m of quote.matchAll(MONTH_DAY)) found.push({ text: m[0], year: m[3] ? Number(m[3]) : null, month: monthNumber(m[1]), day: Number(m[2]) });
  for (const m of quote.matchAll(NUMERIC)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
    if (a > 12 && b <= 12) found.push({ text: m[0], year, month: b, day: a });
    else if (b > 12 && a <= 12) found.push({ text: m[0], year, month: a, day: b });
    else if (a === b) found.push({ text: m[0], year, month: a, day: b });
  }
  return found;
}

function normalise(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function checkFreightDate(value: string | null, evidence: string | null, receivedDate: string): FreightDateCheck {
  if (value === null || value.trim() === "") return { ok: true };
  const quote = evidence ?? "";

  for (const m of quote.matchAll(NUMERIC)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a !== b && a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      return { ok: false, why: `"${m[0]}" can be read as day/month or month/day` };
    }
  }

  const v = value.trim();
  const isoValue = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!isoValue) {
    if (normalise(quote).includes(normalise(v))) return { ok: true };
    return { ok: false, why: `"${v}" is neither a calendar date nor the words used in the email` };
  }

  const [y, m, d] = [Number(isoValue[1]), Number(isoValue[2]), Number(isoValue[3])];
  if (!isRealDate(y, m, d)) return { ok: false, why: `"${v}" is not a real calendar date` };

  // 2000 stands in for a missing year: a leap year, so 29 February is kept.
  const written = writtenDates(quote).filter((w) => w.month >= 1 && isRealDate(w.year ?? 2000, w.month, w.day));
  if (written.length === 0) {
    return { ok: false, why: `the quote "${quote}" has no calendar date to check ${v} against` };
  }
  const match = written.find((w) => iso(w.year ?? resolveYear(w.month, w.day, receivedDate), w.month, w.day) === v);
  if (!match) {
    const first = written[0];
    const meant = iso(first.year ?? resolveYear(first.month, first.day, receivedDate), first.month, first.day);
    return { ok: false, why: `the quote says "${first.text}", which is ${meant}, not ${v}` };
  }
  const weekdays = [...quote.matchAll(WEEKDAY)].map((w) => w[0]);
  if (weekdays.length > 0) {
    const actual = WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    if (!weekdays.some((w) => w.toLowerCase() === actual.toLowerCase())) {
      return { ok: false, why: `${v} is a ${actual}, but the quote says ${weekdays.join(", ")}` };
    }
  }
  return { ok: true };
}
