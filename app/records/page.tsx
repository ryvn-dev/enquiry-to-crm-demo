import Link from "next/link";
import { getDestinations, getStore } from "../../lib/crm/destinations.ts";
import type { AuditEntry } from "../../lib/crm/types.ts";
import { ENQUIRY_TYPE_LABELS, longDateTime, shortDateTime } from "../../lib/display.ts";
import { FIELD_LABELS } from "../../lib/extraction/schema.ts";
import { ROUTE_LABELS, type Route } from "../../lib/route.ts";
import { resetDemoAction } from "../actions.ts";
import { ScenarioSwitch } from "../inbox-list.tsx";

export const dynamic = "force-dynamic";

const DESTINATION_NAMES: Record<string, string> = { local: "CRM store", csv: "CSV file", webhook: "Webhook" };

function Value({ v }: { v: string | null }) {
  return v === null ? <span className="null">Not set</span> : <>{v}</>;
}

function AuditItem({ entry }: { entry: AuditEntry }) {
  const approved = entry.action === "approved";
  return (
    <li className="audit-item">
      <div className="audit-line">
        <span className={`audit-action audit-action-${entry.action}`}>{approved ? "Approved" : "Rejected"}</span>
        <Link href={`/review/${entry.enquiryId}`}>{entry.enquiryId}</Link>
        <span className={`badge badge-${entry.suggestedRoute}`}>Rules said: {ROUTE_LABELS[entry.suggestedRoute as Route] ?? entry.suggestedRoute}</span>
        <span className="audit-meta">
          {entry.reviewer} · {longDateTime(entry.at)}
        </span>
      </div>
      {entry.changes.length > 0 && (
        <div className="audit-changes table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Field edited</th>
                <th>Model value</th>
                <th>Saved value</th>
              </tr>
            </thead>
            <tbody>
              {entry.changes.map((c) => (
                <tr key={c.field}>
                  <td className="nowrap">{FIELD_LABELS[c.field]}</td>
                  <td className="old">
                    <Value v={c.modelValue} />
                  </td>
                  <td className="new">
                    <Value v={c.finalValue} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="audit-small">
        {approved && entry.changes.length === 0 && <li>Saved as drafted, no edits</li>}
        {entry.reasons.length > 0 && <li>Flags when decided: {entry.reasons.join("; ")}</li>}
        {entry.note && <li>Note: {entry.note}</li>}
        {entry.destinations.map((d) => (
          <li key={d.destination} className={d.ok ? "dest-ok" : "dest-fail"}>
            {DESTINATION_NAMES[d.destination] ?? d.destination}: {d.detail}
          </li>
        ))}
        <li>
          Draft by {entry.model} ({entry.modelSource === "replay" ? "recorded output" : "live call"})
        </li>
      </ul>
    </li>
  );
}

export default function RecordsPage() {
  const data = getStore().read();
  const records = [...data.records].reverse();
  const audit = [...data.audit].reverse();
  const destinations = getDestinations().map((d) => d.label);

  return (
    <>
      <ScenarioSwitch current="general" general="/records" freight="/freight/records" />
      <div className="page-head">
        <div>
          <h1>Records</h1>
          <p>What has been written to the CRM and who approved it.</p>
          <p className="page-sub">Approved records are written to: {destinations.join(", ")}</p>
        </div>
        <div className="head-actions">
          <a href="/api/export" className="btn btn-primary" download>
            Export CSV
          </a>
          <form action={resetDemoAction}>
            <button type="submit" className="btn btn-quiet">
              Reset demo
            </button>
          </form>
        </div>
      </div>

      <div className="card table-wrap">
        {records.length === 0 ? (
          <div className="empty">
            No records yet. Approve an enquiry in the <Link href="/">Inbox</Link> to create one.
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Contact</th>
                <th>Company</th>
                <th>Request</th>
                <th>Needed by</th>
                <th>Budget</th>
                <th>Type</th>
                <th>Approved</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id}>
                  <td className="contact-cell">
                    <div className="contact-name">
                      <Value v={r.contactName} />
                    </div>
                    <div className="muted">
                      <Value v={r.email} />
                    </div>
                    {r.phone && <div className="muted">{r.phone}</div>}
                  </td>
                  <td>
                    <Value v={r.company} />
                  </td>
                  <td className="request-cell">
                    <Value v={r.request} />
                  </td>
                  <td className="nowrap">
                    <Value v={r.requestedDate} />
                  </td>
                  <td className="nowrap">
                    <Value v={r.budget} />
                  </td>
                  <td className="nowrap">{r.enquiryType ? (ENQUIRY_TYPE_LABELS[r.enquiryType as keyof typeof ENQUIRY_TYPE_LABELS] ?? r.enquiryType) : <span className="null">Not set</span>}</td>
                  <td className="nowrap muted">{shortDateTime(r.approvedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="section-title">
        <h2>Audit log</h2>
        <p>Every approval and rejection, with the model&apos;s value next to any edit.</p>
      </div>
      <div className="card">
        {audit.length === 0 ? (
          <div className="empty">No decisions yet.</div>
        ) : (
          <ul className="audit">
            {audit.map((e) => (
              <AuditItem key={e.id} entry={e} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
