import { loadFreightEmail, loadFreightEmails, type EmailMessage } from "../emails.ts";
import type { Decision } from "../crm/types.ts";
import { getFreightProvider } from "../providers/index.ts";
import { CachingProvider } from "../providers/live-cache.ts";
import { analyseFreight, processFreightEmail, type FreightOutcome } from "./pipeline.ts";
import { getFreightStore } from "./review.ts";

export interface FreightInboxRow {
  email: EmailMessage;
  /** null in live mode when the email has not been sent to the model yet. */
  outcome: FreightOutcome | null;
  decision: Decision | null;
}

function byNewest(a: EmailMessage, b: EmailMessage): number {
  return Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id);
}

/** Freight inbox rows. Same rules as the general inbox: live mode only shows what is already cached. */
export async function listFreightInbox(): Promise<FreightInboxRow[]> {
  const provider = getFreightProvider();
  const decisions = getFreightStore().read().decisions;
  const rows: FreightInboxRow[] = [];
  for (const email of loadFreightEmails().sort(byNewest)) {
    let outcome: FreightOutcome | null;
    if (provider instanceof CachingProvider) {
      const hit = provider.peek(email);
      outcome = hit
        ? {
            ok: true,
            enquiry: {
              email,
              extraction: hit.extraction,
              source: { mode: provider.mode, model: hit.model, producedAt: hit.producedAt, how: hit.how },
              ...analyseFreight(email, hit.extraction),
            },
          }
        : null;
    } else {
      outcome = await processFreightEmail(email, provider);
    }
    rows.push({ email, outcome, decision: decisions[email.id] ?? null });
  }
  return rows;
}

export async function loadFreight(id: string): Promise<{ outcome: FreightOutcome; decision: Decision | null } | null> {
  const email = loadFreightEmail(id);
  if (!email) return null;
  const outcome = await processFreightEmail(email, getFreightProvider());
  return { outcome, decision: getFreightStore().read().decisions[id] ?? null };
}

/** The next freight email in inbox order that nobody has approved or rejected yet. */
export function nextUndecidedFreight(afterId: string): string | null {
  const decisions = getFreightStore().read().decisions;
  const ids = loadFreightEmails().sort(byNewest).map((e) => e.id);
  const start = ids.indexOf(afterId);
  const ordered = [...ids.slice(start + 1), ...ids.slice(0, Math.max(start, 0))];
  return ordered.find((id) => !decisions[id] && id !== afterId) ?? null;
}
