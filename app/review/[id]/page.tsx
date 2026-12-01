import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getStore } from "../../../lib/crm/destinations.ts";
import { RECORD_FIELD_FOR } from "../../../lib/crm/types.ts";
import { ENQUIRY_TYPE_LABELS, URGENCY_LABELS, longDateTime, senderName } from "../../../lib/display.ts";
import { loadEnquiry, nextUndecided } from "../../../lib/enquiries.ts";
import { ENQUIRY_TYPES, FIELD_KEYS, FIELD_LABELS, URGENCY_LEVELS, type FieldKey } from "../../../lib/extraction/schema.ts";
import { evidenceSpans, segmentText, type Segment } from "../../../lib/highlight.ts";
import type { ProcessedEnquiry } from "../../../lib/pipeline.ts";
import { ROUTE_LABELS } from "../../../lib/route.ts";
import { ReviewForm, type FieldView } from "./review-form.tsx";

export const dynamic = "force-dynamic";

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

function EmailPanel({ enquiry }: { enquiry: ProcessedEnquiry }) {
  const text = enquiry.email.raw.normalize("NFC");
  const boundary = text.indexOf("\n\n");
  const quotes: { key: string; label: string; evidence: string | null }[] = FIELD_KEYS.map((k) => ({
    key: k,
    label: FIELD_LABELS[k],
    evidence: enquiry.fields[k].evidence,
  }));
  if (enquiry.requests.length > 1) {
    enquiry.requests.forEach((r, i) => {
      // The Request field often quotes the same text as one of the requests; tag it once, numbered.
      if (r.evidence.trim() === (enquiry.fields.request.evidence ?? "").trim()) {
        quotes[FIELD_KEYS.indexOf("request")].label = `Request ${i + 1}`;
        return;
      }
      quotes.push({ key: `request_${i + 1}`, label: `Request ${i + 1}`, evidence: r.evidence });
    });
  }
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

function display(key: FieldKey, value: string | null): ReactNode {
  if (value === null) return <span className="null">Not set</span>;
  if (key === "enquiry_type") return ENQUIRY_TYPE_LABELS[value as keyof typeof ENQUIRY_TYPE_LABELS] ?? value;
  if (key === "urgency") return URGENCY_LABELS[value] ?? value;
  return value;
}

function DecidedPanel({ enquiry, nextId }: { enquiry: ProcessedEnquiry; nextId: string | null }) {
  const data = getStore().read();
  const id = enquiry.email.id;
  const decision = data.decisions[id];
  const audit = [...data.audit].reverse().find((a) => a.enquiryId === id);
  const record = data.records.find((r) => r.enquiryId === id);
  const approved = decision?.status === "approved";
  return (
    <section className="card" aria-label="Decision">
      <div className="card-head">
        <h2>CRM record</h2>
        <span className={`status ${approved ? "status-approved" : "status-rejected"}`}>{approved ? "Approved" : "Rejected"}</span>
      </div>
      <div className="card-body done">
        <div className="done-head">
          <span className={`done-icon${approved ? "" : " done-icon-rejected"}`} aria-hidden>
            {approved ? (
              <svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            ) : (
              <svg viewBox="0 0 16 16" width="12" height="12"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            )}
          </span>
          {approved && record
            ? `Approved by ${record.approvedBy} and saved as ${record.id}`
            : `Rejected by ${audit?.reviewer ?? "the reviewer"}. Nothing was written to the CRM.`}
        </div>
        {approved && record && (
          <dl className="kv">
            {FIELD_KEYS.map((k) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{FIELD_LABELS[k]}</dt>
                <dd>{display(k, record[RECORD_FIELD_FOR[k]] as string | null)}</dd>
              </div>
            ))}
          </dl>
        )}
        {audit && (
          <p className="decide-hint" style={{ margin: 0 }}>
            {audit.changes.length > 0
              ? `${audit.changes.length} field${audit.changes.length === 1 ? "" : "s"} edited by the reviewer; the model's original values are in the audit log.`
              : approved
                ? "Saved exactly as the model drafted it."
                : audit.note
                  ? `Note: ${audit.note}`
                  : "No note given."}{" "}
            {decision && `Decided ${longDateTime(decision.at)}.`}
          </p>
        )}
        <div className="decide-row">
          {nextId && (
            <Link href={`/review/${nextId}`} className="btn btn-primary">
              Next enquiry
            </Link>
          )}
          <Link href="/records" className="btn btn-secondary">
            Records and audit log
          </Link>
        </div>
      </div>
    </section>
  );
}

function fieldViews(enquiry: ProcessedEnquiry): FieldView[] {
  const flagged = new Set(enquiry.decision.reasons.map((r) => r.field).filter(Boolean));
  return FIELD_KEYS.map((key) => {
    const check = enquiry.fields[key];
    const base = {
      key,
      label: FIELD_LABELS[key],
      value: check.value ?? "",
      status: check.status,
      evidence: check.evidence,
      problem: check.problem ?? null,
      flagged: flagged.has(key),
      wide: key === "request",
    };
    if (key === "urgency") {
      return { ...base, kind: "select" as const, options: [{ value: "", label: "Not stated" }, ...URGENCY_LEVELS.map((u) => ({ value: u, label: URGENCY_LABELS[u] }))] };
    }
    if (key === "enquiry_type") {
      return { ...base, kind: "select" as const, options: ENQUIRY_TYPES.map((t) => ({ value: t, label: ENQUIRY_TYPE_LABELS[t] })) };
    }
    return { ...base, kind: key === "request" ? ("textarea" as const) : ("text" as const) };
  });
}

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await loadEnquiry(id);
  if (!loaded) notFound();
  const { outcome, decision } = loaded;

  if (!outcome.ok) {
    return (
      <>
        <div className="crumbs">
          <Link href="/">Inbox</Link> / {id}
        </div>
        <div className="review-title">
          <h1>{outcome.email.subject}</h1>
        </div>
        <div className="card card-body">
          <div className="form-error">No draft could be produced: {outcome.error.message}</div>
        </div>
      </>
    );
  }

  const enquiry = outcome.enquiry;
  const route = enquiry.decision.route;
  const source = enquiry.source;
  const sourceLine =
    source.mode === "replay"
      ? `Draft by ${source.model}, replayed from an output recorded ${longDateTime(source.producedAt)}.`
      : `Draft by ${source.model}, live call made ${longDateTime(source.producedAt)}.`;

  return (
    <>
      <div className="crumbs">
        <Link href="/">Inbox</Link>
        <span aria-hidden>/</span>
        <span>{senderName(enquiry.email.from)}</span>
      </div>
      <div className="review-title">
        <h1>{enquiry.email.subject}</h1>
        <span className={`badge badge-${route}`}>{ROUTE_LABELS[route]}</span>
      </div>

      <div className="review-grid">
        <EmailPanel enquiry={enquiry} />
        {decision ? (
          <DecidedPanel enquiry={enquiry} nextId={nextUndecided(id)} />
        ) : (
          <ReviewForm
            id={id}
            route={route}
            reasons={enquiry.decision.reasons.map((r) => r.message)}
            requests={enquiry.requests.map((r) => r.summary)}
            fields={fieldViews(enquiry)}
            sourceLine={sourceLine}
          />
        )}
      </div>
    </>
  );
}
