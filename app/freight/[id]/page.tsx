import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { longDateTime, senderName } from "../../../lib/display.ts";
import { loadFreight, nextUndecidedFreight } from "../../../lib/freight/inbox.ts";
import type { ProcessedFreight } from "../../../lib/freight/pipeline.ts";
import { freightDraftValues, getFreightStore, type FreightEditKey } from "../../../lib/freight/review.ts";
import { EMAIL_TYPES, EMAIL_TYPE_LABELS, FREIGHT_FIELD_LABELS, MODES, MODE_LABELS, REQUIREMENT_LABELS, type FreightFieldKey } from "../../../lib/freight/schema.ts";
import type { ConversionCheck } from "../../../lib/freight/units.ts";
import type { FieldStatus } from "../../../lib/grounding.ts";
import { ROUTE_LABELS } from "../../../lib/route.ts";
import { EmailView, type Quote } from "../../email-view.tsx";
import { FreightForm, type ChipTone, type FieldGroup, type FreightFieldView, type ListItemView } from "./freight-form.tsx";

export const dynamic = "force-dynamic";

const LABELS: Record<FreightEditKey, string> = {
  ...FREIGHT_FIELD_LABELS,
  gross_weight: "Gross weight, as written",
  volume: "Volume, as written",
  gross_weight_kg: "Gross weight, kg",
  volume_cbm: "Volume, CBM",
};

const GROUPS: { title: string; keys: FreightEditKey[] }[] = [
  { title: "Sender", keys: ["email_type", "shipper_company", "contact_name", "contact_email"] },
  { title: "Route", keys: ["origin", "destination", "mode", "incoterm"] },
  { title: "Cargo", keys: ["cargo_description", "pieces", "dangerous_goods", "dg_class"] },
  { title: "Weight and volume", keys: ["gross_weight", "gross_weight_kg", "volume", "volume_cbm"] },
  { title: "Dates", keys: ["cargo_ready_date", "reply_by"] },
];

const CHIP: Record<FieldStatus, { tone: ChipTone; text: string }> = {
  grounded: { tone: "grounded", text: "In email" },
  ungrounded: { tone: "ungrounded", text: "Not backed by email" },
  missing: { tone: "missing", text: "Not stated" },
};

const DG_LABELS: Record<string, string> = { yes: "Yes", no: "No" };

function selectOptions(key: FreightEditKey, value: string | null): { value: string; label: string }[] | undefined {
  if (key === "email_type") {
    const options = EMAIL_TYPES.map((t) => ({ value: t, label: EMAIL_TYPE_LABELS[t] }));
    return value === null ? [{ value: "", label: "Not set" }, ...options] : options;
  }
  if (key === "mode") return [{ value: "", label: "Unspecified" }, ...MODES.map((m) => ({ value: m, label: MODE_LABELS[m] }))];
  if (key === "dangerous_goods") return [{ value: "", label: "Not stated" }, { value: "yes", label: "Yes" }, { value: "no", label: "No" }];
  return undefined;
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The kg or CBM field: the code's arithmetic and whether the model's number was used. */
function conversionView(
  key: "gross_weight_kg" | "volume_cbm",
  source: "gross_weight" | "volume",
  check: ConversionCheck,
  enquiry: ProcessedFreight,
  value: string | null,
  flaggedSource: boolean,
): FreightFieldView {
  const unit = key === "gross_weight_kg" ? "kg" : "m³";
  const sourceGrounded = enquiry.fields[source].status === "grounded";
  const proposed = check.model === null ? "The model gave no figure." : `The model proposed ${check.model} ${unit}`;
  let chip: { tone: ChipTone; text: string };
  let problem: string | null = check.problem;
  let modelNote: string | null = null;
  if ((check.status === "verified" || check.status === "computed") && !sourceGrounded) {
    chip = { tone: "ungrounded", text: "Not used" };
    problem = `Worked out from a figure that is not in the email, so the draft leaves it empty.`;
    modelNote = check.model === null ? proposed : `${proposed}; not used.`;
  } else if (check.status === "verified") {
    chip = { tone: "grounded", text: "Checked by code" };
    modelNote = `${proposed}, which matches the code's arithmetic.`;
  } else if (check.status === "computed") {
    chip = { tone: "grounded", text: "Worked out by code" };
    modelNote = `${proposed} The figure above is the code's.`;
  } else if (check.status === "mismatch") {
    chip = { tone: "ungrounded", text: "Does not match" };
    modelNote = `${proposed}; not used.`;
  } else if (check.status === "unverifiable") {
    chip = { tone: "ungrounded", text: "Cannot verify" };
    modelNote = check.model === null ? proposed : `${proposed}; not used. Enter the figure after checking with the sender.`;
  } else {
    chip = { tone: "missing", text: "Not stated" };
  }
  return {
    key,
    label: LABELS[key],
    value: value ?? "",
    chip,
    evidence: null,
    problem,
    working: check.working,
    modelNote,
    empty: check.status === "missing" ? (key === "gross_weight_kg" ? "The email gives no weight." : "The email gives no volume or dimensions.") : null,
    flagged: flaggedSource || chip.tone === "ungrounded",
    wide: false,
    placeholder: chip.tone === "ungrounded" ? "Enter after checking" : "Not set",
    kind: "number",
  };
}

function fieldGroups(enquiry: ProcessedFreight): FieldGroup[] {
  const draft = freightDraftValues(enquiry);
  const flagged = new Set<string>(enquiry.decision.reasons.map((r) => r.field).filter((f): f is FreightFieldKey => Boolean(f)));
  // A reported conflict names the figure it is about; mark that field too.
  for (const c of enquiry.conflicts) if (c.field in FREIGHT_FIELD_LABELS) flagged.add(c.field);
  const view = (key: FreightEditKey): FreightFieldView => {
    if (key === "gross_weight_kg") return conversionView(key, "gross_weight", enquiry.weight, enquiry, draft[key], flagged.has("gross_weight"));
    if (key === "volume_cbm") return conversionView(key, "volume", enquiry.volume, enquiry, draft[key], flagged.has("volume"));
    const check = enquiry.fields[key];
    const options = selectOptions(key, draft[key]);
    return {
      key,
      label: LABELS[key],
      value: draft[key] ?? "",
      chip: CHIP[check.status],
      evidence: check.evidence,
      problem: check.status === "ungrounded" && check.problem ? sentence(check.problem) : null,
      working: null,
      modelNote: null,
      empty: check.status === "missing" ? "The email does not say." : null,
      flagged: flagged.has(key),
      wide: false,
      placeholder: "Not set",
      kind: options ? "select" : key === "pieces" ? "number" : "text",
      options,
    };
  };
  return GROUPS.map((g) => ({ title: g.title, fields: g.keys.map(view) }));
}

function quotesFor(enquiry: ProcessedFreight): Quote[] {
  const quotes: Quote[] = (Object.keys(FREIGHT_FIELD_LABELS) as FreightFieldKey[]).map((k) => ({
    key: k,
    label: FREIGHT_FIELD_LABELS[k],
    evidence: enquiry.fields[k].evidence,
  }));
  if (enquiry.shipments.length > 1) {
    enquiry.shipments.forEach((s, i) => quotes.push({ key: `shipment_${i}`, label: `Shipment ${i + 1}`, evidence: s.evidence }));
  }
  enquiry.requirements.forEach((r, i) => quotes.push({ key: `requirement_${i}`, label: REQUIREMENT_LABELS[r.kind], evidence: r.evidence }));
  enquiry.conflicts.forEach((c, i) => c.evidence.forEach((q, j) => quotes.push({ key: `conflict_${i}_${j}`, label: "Conflict", evidence: q })));
  return quotes;
}

function lists(enquiry: ProcessedFreight): { shipments: ListItemView[]; requirements: ListItemView[]; conflicts: ListItemView[] } {
  return {
    // One shipment is already the draft itself; the list only matters when there are several.
    shipments:
      enquiry.shipments.length > 1
        ? enquiry.shipments.map((s) => ({ label: "", text: s.summary, evidence: [s.evidence], grounded: s.grounded }))
        : [],
    requirements: enquiry.requirements.map((r) => ({ label: `${REQUIREMENT_LABELS[r.kind]}:`, text: r.summary, evidence: [r.evidence], grounded: r.grounded })),
    conflicts: enquiry.conflicts.map((c) => ({ label: `${c.field}:`, text: c.detail, evidence: c.evidence, grounded: c.grounded })),
  };
}

function display(key: FreightEditKey, value: string | null): ReactNode {
  if (value === null) return <span className="null">Not set</span>;
  if (key === "email_type") return EMAIL_TYPE_LABELS[value as keyof typeof EMAIL_TYPE_LABELS] ?? value;
  if (key === "mode") return MODE_LABELS[value as keyof typeof MODE_LABELS] ?? value;
  if (key === "dangerous_goods") return DG_LABELS[value] ?? value;
  return value;
}

function DecidedPanel({ id, nextId }: { id: string; nextId: string | null }) {
  const data = getFreightStore().read();
  const decision = data.decisions[id];
  const audit = [...data.audit].reverse().find((a) => a.enquiryId === id);
  const record = data.records.find((r) => r.enquiryId === id);
  const approved = decision?.status === "approved";
  return (
    <section className="card" aria-label="Decision">
      <div className="card-head">
        <h2>Quote request record</h2>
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
          {approved && record ? `Approved by ${record.approvedBy} and saved as ${record.id}` : `Rejected by ${audit?.reviewer ?? "the reviewer"}. Nothing was saved.`}
        </div>
        {approved && record && (
          <dl className="kv">
            {GROUPS.flatMap((g) => g.keys).map((k) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{LABELS[k]}</dt>
                <dd>{display(k, record.values[k])}</dd>
              </div>
            ))}
            {record.specialRequirements.length > 0 && (
              <>
                <dt>Special requirements</dt>
                <dd>{record.specialRequirements.map((r) => `${REQUIREMENT_LABELS[r.kind]}: ${r.detail}`).join("; ")}</dd>
              </>
            )}
          </dl>
        )}
        {audit && (
          <p className="decide-hint" style={{ margin: 0 }}>
            {audit.changes.length > 0
              ? `${audit.changes.length} field${audit.changes.length === 1 ? "" : "s"} edited by the reviewer; the draft values are in the audit log.`
              : approved
                ? "Saved exactly as drafted."
                : audit.note
                  ? `Note: ${audit.note}`
                  : "No note given."}{" "}
            {decision && `Decided ${longDateTime(decision.at)}.`}
          </p>
        )}
        <div className="decide-row">
          {nextId && (
            <Link href={`/freight/${nextId}`} className="btn btn-primary">
              Next email
            </Link>
          )}
          <Link href="/freight/records" className="btn btn-secondary">
            Records and audit log
          </Link>
        </div>
      </div>
    </section>
  );
}

export default async function FreightReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await loadFreight(id);
  if (!loaded) notFound();
  const { outcome, decision } = loaded;

  if (!outcome.ok) {
    return (
      <>
        <div className="crumbs">
          <Link href="/freight">Freight inbox</Link>
          <span aria-hidden>/</span>
          <span>{id}</span>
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
        <Link href="/freight">Freight inbox</Link>
        <span aria-hidden>/</span>
        <span>{senderName(enquiry.email.from)}</span>
      </div>
      <div className="review-title">
        <h1>{enquiry.email.subject}</h1>
        <span className={`badge badge-${route}`}>{ROUTE_LABELS[route]}</span>
      </div>

      <div className="review-grid">
        <EmailView raw={enquiry.email.raw} quotes={quotesFor(enquiry)} />
        {decision ? (
          <DecidedPanel id={id} nextId={nextUndecidedFreight(id)} />
        ) : (
          <FreightForm
            id={id}
            route={route}
            reasons={enquiry.decision.reasons.map((r) => r.message)}
            groups={fieldGroups(enquiry)}
            {...lists(enquiry)}
            sourceLine={sourceLine}
          />
        )}
      </div>
    </>
  );
}
