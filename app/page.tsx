import { listInbox } from "../lib/enquiries.ts";
import type { Route } from "../lib/route.ts";
import { InboxList, ROUTES, RouteFilters, ScenarioSwitch, routeOf } from "./inbox-list.tsx";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ route?: string }> }) {
  const { route: wanted } = await searchParams;
  const rows = await listInbox();
  const filter = ROUTES.includes(wanted as Route) ? (wanted as Route) : null;
  const shown = filter ? rows.filter((r) => routeOf(r) === filter) : rows;
  const open = rows.filter((r) => !r.decision).length;

  return (
    <>
      <ScenarioSwitch current="general" general="/" freight="/freight" />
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

      <RouteFilters base="/" rows={rows} filter={filter} />
      <InboxList rows={shown} hrefFor={(id) => `/review/${id}`} />
    </>
  );
}
