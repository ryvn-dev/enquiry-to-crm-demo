import type { FieldKey } from "./extraction/schema.ts";

export type FieldStatus = "grounded" | "ungrounded" | "missing";

export interface FieldCheck<K extends string = FieldKey> {
  key: K;
  value: string | null;
  evidence: string | null;
  status: FieldStatus;
  /** Why a field is ungrounded, in plain words. */
  problem?: string;
}

/**
 * Normalisation applied to both the quote and the email before matching.
 * It only removes differences that do not change the words:
 * Unicode form, curly versus straight quotes, dash variants, the ">" markers
 * at the start of quoted reply lines, and runs of whitespace.
 * It does not change case, spelling or punctuation, so a paraphrase or a
 * corrected typo does not match.
 */
export function normaliseForMatch(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/ /g, " ")
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function quoteOccursIn(quote: string, text: string): boolean {
  const q = normaliseForMatch(quote);
  if (q.length === 0) return false;
  return normaliseForMatch(text).includes(q);
}

/** Position of the quote in the original text, for highlighting. Null when not found. */
export function locateQuote(quote: string, text: string): { start: number; end: number } | null {
  const q = normaliseForMatch(quote);
  if (q.length === 0) return null;
  // Build the normalised text while remembering where each normalised
  // character came from in the original, so a match maps back exactly.
  const map: number[] = [];
  let norm = "";
  const source = text.normalize("NFC");
  let atLineStart = true;
  let pendingSpace = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (atLineStart) {
      if (ch === " " || ch === "\t") continue;
      if (ch === ">") {
        if (source[i + 1] === " " || source[i + 1] === "\t") i++;
        continue;
      }
      atLineStart = false;
    }
    if (ch === "\n") {
      atLineStart = true;
      pendingSpace = norm.length > 0;
      continue;
    }
    if (/\s/.test(ch)) {
      pendingSpace = norm.length > 0;
      continue;
    }
    if (pendingSpace) {
      norm += " ";
      map.push(i);
      pendingSpace = false;
    }
    norm += normaliseForMatch(ch) || ch;
    map.push(i);
  }
  const at = norm.indexOf(q);
  if (at === -1) return null;
  return { start: map[at], end: map[at + q.length - 1] + 1 };
}

function digits(s: string): string {
  return s.replace(/\D/g, "");
}

export function checkField(key: FieldKey, value: string | null, evidence: string | null, emailText: string): FieldCheck {
  if (value === null || value.trim() === "") {
    return { key, value: null, evidence: null, status: "missing" };
  }
  if (evidence === null || evidence.trim() === "") {
    return { key, value, evidence: null, status: "ungrounded", problem: "no evidence quote was given" };
  }
  if (!quoteOccursIn(evidence, emailText)) {
    return { key, value, evidence, status: "ungrounded", problem: "evidence quote not found in the email" };
  }
  if (key === "email" && !normaliseForMatch(evidence).toLowerCase().includes(value.trim().toLowerCase())) {
    return { key, value, evidence, status: "ungrounded", problem: "the value does not appear in its evidence quote" };
  }
  if (key === "phone" && (digits(value).length === 0 || !digits(evidence).includes(digits(value)))) {
    return { key, value, evidence, status: "ungrounded", problem: "the value does not appear in its evidence quote" };
  }
  return { key, value, evidence, status: "grounded" };
}
