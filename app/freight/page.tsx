import { listFreightInbox } from "../../lib/freight/inbox.ts";
import { OWN_DOMAIN } from "../../lib/freight/route.ts";
import type { Route } from "../../lib/route.ts";
import { InboxList, ROUTES, RouteFilters, ScenarioSwitch, routeOf } from "../inbox-list.tsx";

export const dynamic = "force-dynamic";

export default async function FreightInboxPage({ searchParams }: { searchParams: Promise<{ route?: string }> }) {
  const { route: wanted } = await searchParams;
  const rows = await listFreightInbox();
  const filter = ROUTES.includes(wanted as Route) ? (wanted as Route) : null;
  const shown = filter ? rows.filter((r) => routeOf(r) === filter) : rows;
  const open = rows.filter((r) => !r.decision).length;

  return (
    <>
      <ScenarioSwitch current="freight" general="/" freight="/freight" />
      <div className="page-head">
        <div>
          <h1>Inbox</h1>
          <p>
            The shared sales mailbox of Bramblegate Freight ({`sales@${OWN_DOMAIN}`}), a made-up forwarder. Claude drafts a
            quote request from each email, code checks every quote and redoes every unit conversion, and fixed rules sort
            it into one of three routes. {open} of {rows.length} still need a decision.
          </p>
        </div>
      </div>

      <RouteFilters base="/freight" rows={rows} filter={filter} />
      <InboxList rows={shown} hrefFor={(id) => `/freight/${id}`} />
    </>
  );
}
