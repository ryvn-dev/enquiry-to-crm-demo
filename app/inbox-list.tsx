import Link from "next/link";
import type { EmailMessage } from "../lib/emails.ts";
import { preview, senderName, shortDateTime } from "../lib/display.ts";
import { ROUTE_LABELS, type Route } from "../lib/route.ts";

export const ROUTES: Route[] = ["ready_for_approval", "needs_attention", "suggest_discard"];

/** What both inboxes need from a row; the general and freight rows both have this shape. */
export interface InboxRowLike {
  email: EmailMessage;
  outcome: null | { ok: true; enquiry: { decision: { route: Route; reasons: { message: string }[] } } } | { ok: false; error: { message: string } };
  decision: { status: string } | null;
}

export function routeOf(row: InboxRowLike): Route | null {
  return row.outcome?.ok ? row.outcome.enquiry.decision.route : null;
}

function Status({ row }: { row: InboxRowLike }) {
  if (row.decision?.status === "approved") return <span className="status status-approved">Approved</span>;
  if (row.decision?.status === "rejected") return <span className="status status-rejected">Rejected</span>;
  return <span className="status status-open">To review</span>;
}

function RowBadge({ row }: { row: InboxRowLike }) {
  if (row.outcome === null) return <span className="badge badge-neutral">Not processed yet</span>;
  if (!row.outcome.ok) return <span className="badge badge-suggest_discard">Error</span>;
  const route = row.outcome.enquiry.decision.route;
  return <span className={`badge badge-${route}`}>{ROUTE_LABELS[route]}</span>;
}

function reasonLine(row: InboxRowLike): string | null {
  if (!row.outcome) return null;
  if (!row.outcome.ok) return row.outcome.error.message;
  const reasons = row.outcome.enquiry.decision.reasons;
  if (reasons.length === 0 || row.outcome.enquiry.decision.route === "suggest_discard") return null;
  return reasons.map((r) => r.message).join(" · ");
}

/** "General enquiries | Freight quote requests". */
export function ScenarioSwitch({ current, general, freight }: { current: "general" | "freight"; general: string; freight: string }) {
  return (
    <nav className="scenarios" aria-label="Scenario">
      <Link href={general} className="scenario" aria-current={current === "general" ? "page" : undefined}>
        General enquiries
      </Link>
      <Link href={freight} className="scenario" aria-current={current === "freight" ? "page" : undefined}>
        Freight quote requests
      </Link>
    </nav>
  );
}

export function RouteFilters({ base, rows, filter }: { base: string; rows: InboxRowLike[]; filter: Route | null }) {
  return (
    <nav className="filters" aria-label="Filter by route">
      <Link href={base} className="filter" aria-current={filter === null ? "true" : undefined}>
        All <span className="filter-count">{rows.length}</span>
      </Link>
      {ROUTES.map((r) => (
        <Link key={r} href={`${base}?route=${r}`} className="filter" aria-current={filter === r ? "true" : undefined}>
          {ROUTE_LABELS[r]} <span className="filter-count">{rows.filter((row) => routeOf(row) === r).length}</span>
        </Link>
      ))}
    </nav>
  );
}

export function InboxList({ rows, hrefFor }: { rows: InboxRowLike[]; hrefFor: (id: string) => string }) {
  return (
    <ul className="card inbox">
      {rows.length === 0 && <li className="empty">Nothing here.</li>}
      {rows.map((row) => {
        const reason = reasonLine(row);
        return (
          <li key={row.email.id} className={`inbox-row${row.decision ? " row-decided" : ""}`}>
            <Link href={hrefFor(row.email.id)} className="inbox-link">
              <div className="inbox-from">
                {senderName(row.email.from)}
                <span className="inbox-date">{shortDateTime(row.email.date)}</span>
              </div>
              <div className="inbox-main">
                <div className="inbox-subject">{row.email.subject}</div>
                {reason ? <div className="inbox-reason">{reason}</div> : <div className="inbox-preview">{preview(row.email.body)}</div>}
              </div>
              <div className="inbox-side">
                <RowBadge row={row} />
                <Status row={row} />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
