import Link from "next/link";
import { listInbox, type InboxRow } from "../lib/enquiries.ts";
import { ROUTE_LABELS, type Route } from "../lib/route.ts";
import { preview, senderName, shortDateTime } from "../lib/display.ts";

export const dynamic = "force-dynamic";

const ROUTES: Route[] = ["ready_for_approval", "needs_attention", "suggest_discard"];

function routeOf(row: InboxRow): Route | null {
  return row.outcome?.ok ? row.outcome.enquiry.decision.route : null;
}

function Status({ row }: { row: InboxRow }) {
  if (row.decision?.status === "approved") return <span className="status status-approved">Approved</span>;
  if (row.decision?.status === "rejected") return <span className="status status-rejected">Rejected</span>;
  return <span className="status status-open">To review</span>;
}

function RowBadge({ row }: { row: InboxRow }) {
  if (row.outcome === null) return <span className="badge badge-neutral">Not processed yet</span>;
  if (!row.outcome.ok) return <span className="badge badge-suggest_discard">Error</span>;
  const route = row.outcome.enquiry.decision.route;
  return <span className={`badge badge-${route}`}>{ROUTE_LABELS[route]}</span>;
}

function reasonLine(row: InboxRow): string | null {
  if (!row.outcome) return null;
  if (!row.outcome.ok) return row.outcome.error.message;
  const reasons = row.outcome.enquiry.decision.reasons;
  if (reasons.length === 0 || row.outcome.enquiry.decision.route === "suggest_discard") return null;
  return reasons.map((r) => r.message).join(" · ");
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ route?: string }> }) {
  const { route: wanted } = await searchParams;
  const rows = await listInbox();
  const filter = ROUTES.includes(wanted as Route) ? (wanted as Route) : null;
  const shown = filter ? rows.filter((r) => routeOf(r) === filter) : rows;
  const open = rows.filter((r) => !r.decision).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inbox</h1>
          <p>
            Enquiries sent to Copperline Print Co., a made-up print shop. Claude drafts a CRM record from each one, the
            draft is checked against the email, and fixed rules sort it into one of three routes. {open} of {rows.length}{" "}
            still need a decision.
          </p>
        </div>
      </div>

      <nav className="filters" aria-label="Filter by route">
        <Link href="/" className="filter" aria-current={filter === null ? "true" : undefined}>
          All <span className="filter-count">{rows.length}</span>
        </Link>
        {ROUTES.map((r) => (
          <Link key={r} href={`/?route=${r}`} className="filter" aria-current={filter === r ? "true" : undefined}>
            {ROUTE_LABELS[r]} <span className="filter-count">{rows.filter((row) => routeOf(row) === r).length}</span>
          </Link>
        ))}
      </nav>

      <ul className="card inbox">
        {shown.length === 0 && <li className="empty">Nothing here.</li>}
        {shown.map((row) => {
          const reason = reasonLine(row);
          return (
            <li key={row.email.id} className={`inbox-row${row.decision ? " row-decided" : ""}`}>
              <Link href={`/review/${row.email.id}`} className="inbox-link">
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
    </>
  );
}
