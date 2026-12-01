"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { csvExportFile, getDestinations, getStore } from "../lib/crm/destinations.ts";
import { reviewerName } from "../lib/display.ts";
import { loadEnquiry } from "../lib/enquiries.ts";
import { FIELD_KEYS } from "../lib/extraction/schema.ts";
import { approveEnquiry, rejectEnquiry, resetDemo, type FieldValues } from "../lib/review.ts";

export interface DecideState {
  error: string | null;
}

/**
 * Approve or reject, depending on which button was pressed. This is the only
 * place the UI can cause a CRM write, and it only does so for "approve".
 */
export async function decide(_prev: DecideState, form: FormData): Promise<DecideState> {
  const id = String(form.get("id") ?? "");
  const loaded = await loadEnquiry(id);
  if (!loaded) return { error: "That enquiry does not exist" };
  if (!loaded.outcome.ok) return { error: `No draft to save: ${loaded.outcome.error.message}` };
  const enquiry = loaded.outcome.enquiry;
  const deps = { store: getStore(), destinations: getDestinations() };

  const choice = form.get("decision");
  if (choice === "reject") {
    const result = await rejectEnquiry({ enquiry, reviewer: reviewerName(), note: String(form.get("note") ?? "") }, deps);
    if (!result.ok) return { error: result.error };
  } else if (choice === "approve") {
    const values = {} as FieldValues;
    for (const key of FIELD_KEYS) {
      const v = form.get(key);
      values[key] = typeof v === "string" ? v : null;
    }
    const result = await approveEnquiry(
      { enquiry, values, reviewer: reviewerName(), acknowledged: form.get("acknowledged") === "on" },
      deps,
    );
    if (!result.ok) return { error: result.error };
  } else {
    return { error: "Choose Approve or Reject" };
  }

  revalidatePath("/", "layout");
  redirect(`/review/${id}`);
}

export async function resetDemoAction(): Promise<void> {
  await resetDemo(getStore(), csvExportFile());
  revalidatePath("/", "layout");
  redirect("/records");
}
