"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { reviewerName } from "../../lib/display.ts";
import { loadFreight } from "../../lib/freight/inbox.ts";
import { FREIGHT_EDIT_KEYS, approveFreight, getFreightStore, rejectFreight, resetFreightDemo, type FreightValues } from "../../lib/freight/review.ts";

export interface FreightDecideState {
  error: string | null;
}

/** Approve or reject a freight draft. The only place the UI can save a quote request record. */
export async function decideFreight(_prev: FreightDecideState, form: FormData): Promise<FreightDecideState> {
  const id = String(form.get("id") ?? "");
  const loaded = await loadFreight(id);
  if (!loaded) return { error: "That email does not exist" };
  if (!loaded.outcome.ok) return { error: `No draft to save: ${loaded.outcome.error.message}` };
  const enquiry = loaded.outcome.enquiry;
  const deps = { store: getFreightStore() };

  const choice = form.get("decision");
  if (choice === "reject") {
    const result = await rejectFreight({ enquiry, reviewer: reviewerName(), note: String(form.get("note") ?? "") }, deps);
    if (!result.ok) return { error: result.error };
  } else if (choice === "approve") {
    const values = {} as FreightValues;
    for (const key of FREIGHT_EDIT_KEYS) {
      const v = form.get(key);
      values[key] = typeof v === "string" ? v : null;
    }
    const result = await approveFreight({ enquiry, values, reviewer: reviewerName(), acknowledged: form.get("acknowledged") === "on" }, deps);
    if (!result.ok) return { error: result.error };
  } else {
    return { error: "Choose Approve or Reject" };
  }

  revalidatePath("/", "layout");
  redirect(`/freight/${id}`);
}

export async function resetFreightAction(): Promise<void> {
  await resetFreightDemo(getFreightStore());
  revalidatePath("/", "layout");
  redirect("/freight/records");
}
