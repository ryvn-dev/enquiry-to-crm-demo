import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { loadFreightEmails } from "../lib/emails.ts";
import { processFreightEmail, type ProcessedFreight } from "../lib/freight/pipeline.ts";
import { approveFreight, freightDraftValues, getFreightStore, rejectFreight, resetFreightDemo, validateFreightValues } from "../lib/freight/review.ts";
import { FREIGHT_SPEC } from "../lib/freight/spec.ts";
import { ReplayProvider, recordingsDir } from "../lib/providers/replay.ts";
import { scratchDir } from "./helpers.ts";

async function freight(id: string): Promise<ProcessedFreight> {
  const email = loadFreightEmails().find((e) => e.id === id)!;
  const outcome = await processFreightEmail(email, new ReplayProvider(recordingsDir("freight"), FREIGHT_SPEC));
  assert.ok(outcome.ok);
  return outcome.enquiry;
}

function setup(name: string) {
  const store = getFreightStore(path.join(scratchDir(name), "freight-store.json"));
  let n = 0;
  return { store, deps: { store, now: () => "2026-12-01T10:00:00.000Z", newId: () => `id${++n}` } };
}

test("approving a ready freight request saves one record with the verified kg and CBM", async () => {
  const e = await freight("f01");
  assert.equal(e.decision.route, "ready_for_approval");
  const { store, deps } = setup("freight-approve-ready");
  const result = await approveFreight({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  const data = store.read();
  assert.equal(data.records.length, 1);
  assert.equal(data.records[0].grossWeightKg, 86);
  assert.equal(data.records[0].volumeCbm, 0.288);
  assert.equal(data.records[0].values.contact_email, "k.vollmer@feldkamp-antriebe.example");
  assert.deepEqual(data.audit[0].changes, []);
  assert.equal(data.decisions.f01.status, "approved");
});

test("a number the code could not verify is left empty in the draft, and approval needs a person to enter it", async () => {
  const e = await freight("f17");
  assert.equal(freightDraftValues(e).gross_weight_kg, null);
  const { store, deps } = setup("freight-unverified-kg");
  const noAck = await approveFreight({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  assert.equal(noAck.ok, false);
  const noKg = await approveFreight({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(noKg.ok, false);
  if (!noKg.ok) assert.match(noKg.error, /Gross weight in kg is required/);
  const ok = await approveFreight({ enquiry: e, values: { gross_weight_kg: "10886.2" }, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(ok.ok, true, ok.ok ? "" : ok.error);
  assert.deepEqual(store.read().audit[0].changes, [{ field: "gross_weight_kg", modelValue: null, finalValue: "10886.2" }]);
});

test("a number worked out from an as-written value that is not in the email is left empty", async () => {
  const e = await freight("f21");
  assert.equal(e.fields.volume.status, "ungrounded");
  assert.equal(e.volume.status, "verified");
  const draft = freightDraftValues(e);
  assert.equal(draft.volume_cbm, null);
  assert.equal(draft.gross_weight_kg, "1400");
});

test("an incoterm outside Incoterms 2020 cannot be saved until it is corrected", async () => {
  const e = await freight("f23");
  const { deps } = setup("freight-ddu");
  const ddu = await approveFreight({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(ddu.ok, false);
  if (!ddu.ok) assert.match(ddu.error, /not an Incoterms 2020 rule/);
  const dap = await approveFreight({ enquiry: e, values: { incoterm: "dap" }, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(dap.ok, true, dap.ok ? "" : dap.error);
  if (dap.ok) assert.equal(dap.record?.values.incoterm, "DAP");
});

test("an email that is not a quote request cannot be saved as one", async () => {
  const e = await freight("f11");
  const { deps } = setup("freight-not-quote");
  const result = await approveFreight({ enquiry: e, values: { gross_weight_kg: "1000" }, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /Only quote requests/);
});

test("the final values are validated: email, required places, positive numbers", () => {
  const base = {
    email_type: "quote_request", shipper_company: null, contact_name: null, contact_email: "a@b.example", origin: "Leeds", destination: "Toronto",
    mode: "air", incoterm: "DAP", cargo_description: null, pieces: "3", gross_weight: "1,850 kg", volume: null, cargo_ready_date: null,
    dangerous_goods: null, dg_class: null, reply_by: null, gross_weight_kg: "1850", volume_cbm: null,
  };
  assert.equal(validateFreightValues(base), null);
  assert.match(validateFreightValues({ ...base, contact_email: "a@" }) ?? "", /not a valid address/);
  assert.match(validateFreightValues({ ...base, destination: null }) ?? "", /Destination is required/);
  assert.match(validateFreightValues({ ...base, gross_weight_kg: "-5" }) ?? "", /positive number/);
  assert.match(validateFreightValues({ ...base, gross_weight_kg: "1,850" }) ?? "", /positive number/);
  assert.match(validateFreightValues({ ...base, pieces: "2.5" }) ?? "", /whole number/);
  assert.match(validateFreightValues({ ...base, mode: "rail" }) ?? "", /Mode/);
});

test("rejecting writes an audit entry and no record; a decided email cannot be decided again", async () => {
  const e = await freight("f12");
  const { store, deps } = setup("freight-reject");
  const r = await rejectFreight({ enquiry: e, reviewer: "Test reviewer", note: " sales pitch " }, deps);
  assert.equal(r.ok, true);
  const data = store.read();
  assert.equal(data.records.length, 0);
  assert.equal(data.audit[0].note, "sales pitch");
  const again = await approveFreight({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: true }, deps);
  assert.equal(again.ok, false);
});

test("reset clears freight records, audit and decisions", async () => {
  const e = await freight("f01");
  const { store, deps } = setup("freight-reset");
  await approveFreight({ enquiry: e, values: {}, reviewer: "Test reviewer", acknowledged: false }, deps);
  await resetFreightDemo(store);
  assert.deepEqual(store.read(), { records: [], audit: [], decisions: {} });
});
