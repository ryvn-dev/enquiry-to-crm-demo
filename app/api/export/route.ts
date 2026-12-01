import { recordsToCsv } from "../../../lib/crm/csv.ts";
import { getStore } from "../../../lib/crm/destinations.ts";

export const dynamic = "force-dynamic";

/** Downloads every approved record as CSV. The byte-order mark lets spreadsheet apps read non-Latin text correctly. */
export function GET(): Response {
  const csv = recordsToCsv(getStore().read().records);
  return new Response(`﻿${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="crm-records.csv"',
      "cache-control": "no-store",
    },
  });
}
