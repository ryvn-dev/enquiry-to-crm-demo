import Link from "next/link";
import { longDateTime, shortDateTime } from "../../../lib/display.ts";
import { getFreightStore, type FreightAuditEntry, type FreightEditKey } from "../../../lib/freight/review.ts";
import { FREIGHT_FIELD_LABELS, MODE_LABELS } from "../../../lib/freight/schema.ts";
import { ROUTE_LABELS, type Route } from "../../../lib/route.ts";
import { ScenarioSwitch } from "../../inbox-list.tsx";
import { resetFreightAction } from "../actions.ts";

export const dynamic = "force-dynamic";

const LABELS: Record<FreightEditKey, string> = { ...FREIGHT_FIELD_LABELS, gross_weight_kg: "Gross weight, kg", volume_cbm: "Volume, CBM" };

function Value({ v }: { v: string | null }) {
  return v === null ? <span className="null">Not set</span> : <>{v}</>;
}

function AuditItem({ entry }: { entry: FreightAuditEntry }) {
  const approved = entry.action === "approved";
  return (
    <li className="audit-item">
      <div className="audit-line">
        <span className={`audit-action audit-action-${entry.action}`}>{approved ? "Approved" : "Rejected"}</span>
        <Link href={`/freight/${entry.enquiryId}`}>{entry.enquiryId}</Link>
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
                <th>Draft value</th>
                <th>Saved value</th>
              </tr>
            </thead>
            <tbody>
              {entry.changes.map((c) => (
                <tr key={c.field}>
                  <td className="nowrap">{LABELS[c.field]}</td>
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
        <li>
          Draft by {entry.model} ({entry.modelSource === "replay" ? "recorded output" : "live call"})
        </li>
      </ul>
    </li>
  );
}

export default function FreightRecordsPage() {
  const data = getFreightStore().read();
  const records = [...data.records].reverse();
  const audit = [...data.audit].reverse();

  return (
    <>
      <ScenarioSwitch current="freight" general="/records" freight="/freight/records" />
      <div className="page-head">
        <div>
          <h1>Records</h1>
          <p>Quote requests saved after a person approved them, and who approved or rejected what.</p>
          <p className="page-sub">Saved to the demo&apos;s local store (data/freight-store.json).</p>
        </div>
        <div className="head-actions">
          <form action={resetFreightAction}>
            <button type="submit" className="btn btn-quiet">
              Reset freight demo
            </button>
          </form>
        </div>
      </div>

      <div className="card table-wrap">
        {records.length === 0 ? (
          <div className="empty">
            No quote requests saved yet. Approve one in the <Link href="/freight">freight inbox</Link> to create one.
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Contact</th>
                <th>From → to</th>
                <th>Mode</th>
                <th>Cargo</th>
                <th>Kg</th>
                <th>CBM</th>
                <th>Approved</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id}>
                  <td className="contact-cell">
                    <div className="contact-name">
                      <Value v={r.values.shipper_company ?? r.values.contact_name} />
                    </div>
                    <div className="muted">{r.values.contact_email}</div>
                  </td>
                  <td className="request-cell">
                    {r.values.origin} → {r.values.destination}
                    {r.values.incoterm && <div className="muted">{r.values.incoterm}</div>}
                  </td>
                  <td className="nowrap">{r.values.mode ? (MODE_LABELS[r.values.mode as keyof typeof MODE_LABELS] ?? r.values.mode) : <span className="null">Unspecified</span>}</td>
                  <td className="request-cell">
                    <Value v={r.values.cargo_description} />
                    {r.values.dangerous_goods === "yes" && <div className="muted">DG: {r.values.dg_class ?? "class not given"}</div>}
                  </td>
                  <td className="nowrap num">{r.grossWeightKg}</td>
                  <td className="nowrap num">{r.volumeCbm ?? <span className="null">Not set</span>}</td>
                  <td className="nowrap muted">{shortDateTime(r.approvedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="section-title">
        <h2>Audit log</h2>
        <p>Every approval and rejection, with the draft value next to any edit.</p>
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
