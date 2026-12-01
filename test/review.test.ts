import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { loadSampleEmails } from "../lib/emails.ts";
import { processEmail, type ProcessedEnquiry } from "../lib/pipeline.ts";
import { ReplayProvider } from "../lib/providers/replay.ts";
import { JsonStore } from "../lib/crm/store.ts";
import { LocalStoreAdapter } from "../lib/crm/local-store-adapter.ts";
import { approveEnquiry, modelValues, rejectEnquiry, resetDemo } from "../lib/review.ts";
import type { CrmAdapter } from "../lib/crm/types.ts";
import { scratchDir } from "./helpers.ts";

async function enquiry(id: string): Promise<ProcessedEnquiry> {
  const email = loadSampleEmails().find((e) => e.id === id)!;
  const outcome = await processEmail(email, new ReplayProvider());
  assert.ok(outcome.ok);
  return outcome.enquiry;
}

function setup(name: string, extra: CrmAdapter[] = []) {
  const store = new JsonStore(path.join(scratchDir(name), "store.json"));
  let n = 0;
  return {
    store,
    deps: { store, destinations: [new LocalStoreAdapter(store), ...extra], now: () => "2026-12-01T10:00:00.000Z", newId: () => `id${++n}` },
  };
}

test("approving a ready enquiry writes one record and one audit entry", async () => {
  const e = await enquiry("e01");
  assert.equal(e.decision.route, "ready_for_approval");
  const { store, deps } = setup("approve-ready");
  const result = await approveEnquiry({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  assert.equal(result.ok, true);
  const data = store.read();
  assert.equal(data.records.length, 1);
  assert.equal(data.records[0].contactName, "Dana Whitlock");
  assert.equal(data.audit.length, 1);
  assert.equal(data.audit[0].action, "approved");
  assert.deepEqual(data.audit[0].changes, []);
  assert.equal(data.decisions.e01.status, "approved");
});

test("reviewer edits are saved and logged next to the model's original value", async () => {
  const e = await enquiry("e01");
  const { store, deps } = setup("approve-edits");
  await approveEnquiry(
    { enquiry: e, values: { ...modelValues(e), budget: "400 GBP", company: "  Fernway Garden Centre Ltd " }, reviewer: "Test reviewer", acknowledged: false },
    deps,
  );
  const data = store.read();
  assert.equal(data.records[0].budget, "400 GBP");
  assert.equal(data.records[0].company, "Fernway Garden Centre Ltd");
  assert.deepEqual(data.audit[0].changes, [
    { field: "company", modelValue: "Fernway Garden Centre", finalValue: "Fernway Garden Centre Ltd" },
    { field: "budget", modelValue: "350 GBP", finalValue: "400 GBP" },
  ]);
});

test("a flagged enquiry cannot be approved until the reviewer confirms the checks", async () => {
  const e = await enquiry("e08");
  assert.equal(e.decision.route, "needs_attention");
  const { store, deps } = setup("approve-flagged");
  const refused = await approveEnquiry({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  assert.equal(refused.ok, false);
  assert.equal(store.read().records.length, 0);
  const accepted = await approveEnquiry(
    { enquiry: e, values: { ...modelValues(e), requested_date: "2026-12-04" }, reviewer: "Test reviewer", acknowledged: true },
    deps,
  );
  assert.equal(accepted.ok, true);
  assert.equal(store.read().records[0].requestedDate, "2026-12-04");
});

test("an invalid email typed by the reviewer blocks the save", async () => {
  const e = await enquiry("e12");
  const { store, deps } = setup("approve-invalid-email");
  const result = await approveEnquiry({ enquiry: e, values: modelValues(e), reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /not a valid address/);
  assert.equal(store.read().records.length, 0);
  const fixed = await approveEnquiry(
    { enquiry: e, values: { ...modelValues(e), email: "kieran.doyle@harbourline-cafe.example" }, reviewer: "Test reviewer", acknowledged: true },
    deps,
  );
  assert.equal(fixed.ok, true);
});

test("a required field left empty blocks the save", async () => {
  const e = await enquiry("e17");
  const { deps } = setup("approve-missing-name");
  const result = await approveEnquiry({ enquiry: e, values: modelValues(e), reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /Contact name is required/);
});

test("rejecting writes an audit entry and no record", async () => {
  const e = await enquiry("e06");
  const { store, deps } = setup("reject");
  const result = await rejectEnquiry({ enquiry: e, reviewer: "Test reviewer", note: "Spam" }, deps);
  assert.equal(result.ok, true);
  const data = store.read();
  assert.equal(data.records.length, 0);
  assert.equal(data.audit[0].action, "rejected");
  assert.equal(data.audit[0].note, "Spam");
});

test("an enquiry can only be decided once", async () => {
  const e = await enquiry("e01");
  const { store, deps } = setup("decide-once");
  await rejectEnquiry({ enquiry: e, reviewer: "Test reviewer", note: null }, deps);
  const again = await approveEnquiry({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(again.ok, false);
  assert.equal(store.read().records.length, 0);
});

test("if the CRM store write fails, nothing is marked approved", async () => {
  const e = await enquiry("e01");
  const store = new JsonStore(path.join(scratchDir("store-fails"), "store.json"));
  const failing: CrmAdapter = { id: "local", label: "Broken", write: async () => ({ destination: "local", ok: false, detail: "disk full" }) };
  const result = await approveEnquiry({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, { store, destinations: [failing] });
  assert.equal(result.ok, false);
  assert.equal(store.read().audit.length, 0);
  assert.equal(store.read().decisions.e01, undefined);
});

test("a failing extra destination is logged without undoing the saved record", async () => {
  const e = await enquiry("e01");
  const failingWebhook: CrmAdapter = { id: "webhook", label: "Webhook", write: async () => ({ destination: "webhook", ok: false, detail: "Webhook answered HTTP 500" }) };
  const { store, deps } = setup("extra-fails", [failingWebhook]);
  const result = await approveEnquiry({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  assert.equal(result.ok, true);
  const data = store.read();
  assert.equal(data.records.length, 1);
  assert.deepEqual(data.audit[0].destinations.map((d) => [d.destination, d.ok]), [["local", true], ["webhook", false]]);
});

test("reset clears records, audit log and decisions", async () => {
  const e = await enquiry("e01");
  const { store, deps } = setup("reset");
  await approveEnquiry({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  await resetDemo(store);
  assert.deepEqual(store.read(), { records: [], audit: [], decisions: {} });
});
