import { loadSampleEmail, loadSampleEmails, type EmailMessage } from "./emails.ts";
import { analyse, processEmail, type PipelineOutcome } from "./pipeline.ts";
import { getProvider } from "./providers/index.ts";
import { CachingProvider } from "./providers/live-cache.ts";
import { getStore } from "./crm/destinations.ts";
import type { Decision } from "./crm/types.ts";

export interface InboxRow {
  email: EmailMessage;
  /** null in live mode when the email has not been sent to the model yet. */
  outcome: PipelineOutcome | null;
  decision: Decision | null;
}

function byNewest(a: EmailMessage, b: EmailMessage): number {
  return Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id);
}

/**
 * Inbox rows. Replay mode reads every recording. Live mode only shows what is
 * already cached, so opening the inbox never sends 24 emails to the API at once;
 * an email is sent when its review screen is opened.
 */
export async function listInbox(): Promise<InboxRow[]> {
  const provider = getProvider();
  const decisions = getStore().read().decisions;
  const emails = loadSampleEmails().sort(byNewest);
  const rows: InboxRow[] = [];
  for (const email of emails) {
    let outcome: PipelineOutcome | null;
    if (provider instanceof CachingProvider) {
      const hit = provider.peek(email);
      outcome = hit
        ? { ok: true, enquiry: { email, extraction: hit.extraction, source: { mode: provider.mode, model: hit.model, producedAt: hit.producedAt, how: hit.how }, ...analyse(email, hit.extraction) } }
        : null;
    } else {
      outcome = await processEmail(email, provider);
    }
    rows.push({ email, outcome, decision: decisions[email.id] ?? null });
  }
  return rows;
}

export async function loadEnquiry(id: string): Promise<{ outcome: PipelineOutcome; decision: Decision | null } | null> {
  const email = loadSampleEmail(id);
  if (!email) return null;
  const outcome = await processEmail(email, getProvider());
  return { outcome, decision: getStore().read().decisions[id] ?? null };
}

/** The next email in inbox order that nobody has approved or rejected yet. */
export function nextUndecided(afterId: string): string | null {
  const decisions = getStore().read().decisions;
  const ids = loadSampleEmails().sort(byNewest).map((e) => e.id);
  const start = ids.indexOf(afterId);
  const ordered = [...ids.slice(start + 1), ...ids.slice(0, Math.max(start, 0))];
  return ordered.find((id) => !decisions[id] && id !== afterId) ?? null;
}
