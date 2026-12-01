import type { ReactNode } from "react";
import { evidenceSpans, segmentText, type Segment } from "../lib/highlight.ts";

export interface Quote {
  key: string;
  label: string;
  evidence: string | null;
}

function renderSegments(segments: Segment[], labels: Map<string, string>): ReactNode[] {
  return segments.map((s) =>
    s.keys.length === 0 ? (
      <span key={s.start}>{s.text}</span>
    ) : (
      <mark key={s.start} className="ev" title={`Evidence for: ${s.keys.map((k) => labels.get(k) ?? k).join(", ")}`}>
        {s.startsHere.map((t) => (
          <span key={t.key} className="ev-tag">
            {t.label}
          </span>
        ))}
        {s.text}
      </mark>
    ),
  );
}

/** The raw email with every quote the draft relies on highlighted and tagged with what it backs. */
export function EmailView({ raw, quotes }: { raw: string; quotes: Quote[] }) {
  const text = raw.normalize("NFC");
  const boundary = text.indexOf("\n\n");
  const labels = new Map(quotes.map((q) => [q.key, q.label]));
  const segments = segmentText(text, evidenceSpans(text, quotes), [boundary, boundary + 2]);
  const head = segments.filter((s) => s.start < boundary);
  const body = segments.filter((s) => s.start >= boundary + 2);
  return (
    <section className="card email-card" aria-label="Email">
      <div className="card-head">
        <h2>Email</h2>
        <span className="legend">
          <mark className="ev" aria-hidden /> quoted as evidence
        </span>
      </div>
      <pre className="email-headers">{renderSegments(head, labels)}</pre>
      <pre className="email-body">{renderSegments(body, labels)}</pre>
    </section>
  );
}
