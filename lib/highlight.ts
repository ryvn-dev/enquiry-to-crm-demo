import { locateQuote } from "./grounding.ts";

export interface Span {
  key: string;
  label: string;
  start: number;
  end: number;
}

export interface Segment {
  start: number;
  text: string;
  /** Fields whose evidence covers this piece of text. Empty for plain text. */
  keys: string[];
  /** Labels of fields whose evidence starts here, shown as small tags. */
  startsHere: { key: string; label: string }[];
}

/** Finds each evidence quote in the email text. Quotes that are not found are left out. */
export function evidenceSpans(text: string, quotes: { key: string; label: string; evidence: string | null }[]): Span[] {
  const spans: Span[] = [];
  for (const q of quotes) {
    if (!q.evidence) continue;
    const at = locateQuote(q.evidence, text);
    if (at) spans.push({ key: q.key, label: q.label, ...at });
  }
  return spans;
}

/**
 * Cuts text into pieces so overlapping evidence quotes can all be shown.
 * Pure function: the review screen renders the result as plain text and <mark> elements.
 */
export function segmentText(text: string, spans: Span[], extraCuts: number[] = []): Segment[] {
  const cuts = new Set<number>([0, text.length, ...extraCuts.filter((c) => c > 0 && c < text.length)]);
  for (const s of spans) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]];
    if (from === to) continue;
    const covering = spans.filter((s) => s.start <= from && s.end >= to);
    segments.push({
      start: from,
      text: text.slice(from, to),
      keys: covering.map((s) => s.key),
      startsHere: spans.filter((s) => s.start === from).map((s) => ({ key: s.key, label: s.label })),
    });
  }
  return segments;
}
