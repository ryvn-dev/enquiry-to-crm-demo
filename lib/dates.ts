// Decides, without the model, whether a requested date can be trusted as one
// calendar date. The model is asked to copy vague dates as written, but this
// check does not rely on it doing so: it also reads the evidence quote.

const RELATIVE_PATTERNS: RegExp[] = [
  /\b(?:next|this|coming)\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i,
  /\b(?:next|this)\s+(?:week|month|year)\b/i,
  /\b(?:today|tonight|tomorrow|asap)\b/i,
  /\bas soon as possible\b/i,
  /\bend of (?:the )?(?:week|month)\b/i,
  /\bin (?:a|one|two|three|\d+) (?:days?|weeks?)\b/i,
  /(?:下週|下周|本週|本周|這週|这周|明天|今天|後天|月底|下個月|下个月)/,
  /\b(?:mañana|hoy|la próxima semana|el próximo)\b/i,
];

const MONTH_NAMES =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i;

const CJK_DATE = /\d{1,2}\s*月\s*\d{1,2}\s*日/;
const ISO_IN_TEXT = /\b\d{4}-\d{2}-\d{2}\b/;
const NUMERIC_DAY_MONTH = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/;

export interface DateCheck {
  ambiguous: boolean;
  why?: string;
}

function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function hasExplicitDate(text: string): boolean {
  return (MONTH_NAMES.test(text) && /\d/.test(text)) || CJK_DATE.test(text) || ISO_IN_TEXT.test(text);
}

export function checkRequestedDate(value: string | null, evidence: string | null): DateCheck {
  if (value === null) return { ambiguous: false };
  const quote = evidence ?? "";
  const numeric = quote.match(NUMERIC_DAY_MONTH);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    if (a !== b && a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      return { ambiguous: true, why: `"${numeric[0]}" can be read as day/month or month/day` };
    }
  }
  if (RELATIVE_PATTERNS.some((p) => p.test(quote)) && !hasExplicitDate(quote)) {
    return { ambiguous: true, why: "the date is relative to when the email was sent" };
  }
  if (!isRealIsoDate(value)) {
    return { ambiguous: true, why: `"${value}" is not a single calendar date` };
  }
  return { ambiguous: false };
}
