import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { JsonStore } from "../lib/crm/store.ts";
import { LocalStoreAdapter } from "../lib/crm/local-store-adapter.ts";
import { CsvFileAdapter, csvCell, recordsToCsv } from "../lib/crm/csv.ts";
import { WebhookAdapter } from "../lib/crm/webhook.ts";
import { getDestinations } from "../lib/crm/destinations.ts";
import type { CrmRecord } from "../lib/crm/types.ts";
import { localServer, scratchDir } from "./helpers.ts";

const record: CrmRecord = {
  id: "rec_test01",
  enquiryId: "e01",
  approvedAt: "2026-12-01T10:00:00.000Z",
  approvedBy: "Test reviewer",
  contactName: "Dana Whitlock",
  company: "Fernway Garden Centre",
  email: "dana.whitlock@fernway-gardens.example",
  phone: "+44 113 496 0571",
  request: 'Two PVC banners, "3m x 1m", with eyelets',
  requestedDate: "2026-12-11",
  budget: "350 GBP",
  urgency: null,
  language: "en",
  enquiryType: "new_business",
};

test("local store saves a record and refuses a second one for the same enquiry", async () => {
  const store = new JsonStore(path.join(scratchDir("local-store"), "store.json"));
  const adapter = new LocalStoreAdapter(store);
  assert.equal((await adapter.write(record)).ok, true);
  const second = await adapter.write({ ...record, id: "rec_other" });
  assert.equal(second.ok, false);
  assert.equal(store.read().records.length, 1);
});

test("concurrent store updates are applied one after another", async () => {
  const store = new JsonStore(path.join(scratchDir("store-queue"), "store.json"));
  const adapter = new LocalStoreAdapter(store);
  await Promise.all(Array.from({ length: 10 }, (_, i) => adapter.write({ ...record, id: `rec_${i}`, enquiryId: `e${i}` })));
  assert.equal(store.read().records.length, 10);
});

test("CSV cells are quoted per RFC 4180", () => {
  assert.equal(csvCell(null), "");
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("two\nlines"), '"two\nlines"');
});

test("CSV cells that a spreadsheet would run as a formula are neutralised", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("+44 113 496 0571"), "+44 113 496 0571", "phone numbers are left alone");
});

test("CSV export has a header and one row per record", () => {
  const csv = recordsToCsv([record]);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^id,enquiryId,approvedAt/);
  assert.match(lines[1], /^rec_test01,e01,/);
});

test("CSV file destination writes the header once and appends rows", async () => {
  const file = path.join(scratchDir("csv-file"), "out.csv");
  const adapter = new CsvFileAdapter(file);
  await adapter.write(record);
  await adapter.write({ ...record, id: "rec_test02", enquiryId: "e02" });
  const lines = readFileSync(file, "utf8").trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(lines.filter((l) => l.startsWith("id,")).length, 1);
});

test("webhook posts the record as JSON with an idempotency key and a valid signature", async () => {
  const server = await localServer((_req, res) => {
    res.writeHead(204);
    res.end();
  });
  try {
    const result = await new WebhookAdapter({ url: `${server.url}/hooks/crm`, secret: "s3cret" }).write(record);
    assert.deepEqual(result, { destination: "webhook", ok: true, detail: "Webhook answered HTTP 204" });
    const req = server.requests[0];
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/hooks/crm");
    assert.equal(req.headers["content-type"], "application/json");
    assert.equal(req.headers["idempotency-key"], "rec_test01");
    const expectedSig = `sha256=${createHmac("sha256", "s3cret").update(req.body).digest("hex")}`;
    assert.equal(req.headers["x-signature"], expectedSig);
    assert.deepEqual(JSON.parse(req.body), { event: "crm.record.approved", record });
  } finally {
    await server.close();
  }
});

test("webhook without a secret sends no signature header", async () => {
  const server = await localServer((_req, res) => {
    res.writeHead(200);
    res.end("ok");
  });
  try {
    await new WebhookAdapter({ url: server.url }).write(record);
    assert.equal(server.requests[0].headers["x-signature"], undefined);
  } finally {
    await server.close();
  }
});

test("webhook reports an error status as a failure", async () => {
  const server = await localServer((_req, res) => {
    res.writeHead(500);
    res.end("boom");
  });
  try {
    const result = await new WebhookAdapter({ url: server.url }).write(record);
    assert.equal(result.ok, false);
    assert.match(result.detail, /HTTP 500/);
  } finally {
    await server.close();
  }
});

test("webhook gives up after the timeout", async () => {
  const server = await localServer(() => {
    // never answers
  });
  try {
    const result = await new WebhookAdapter({ url: server.url, timeoutMs: 200 }).write(record);
    assert.equal(result.ok, false);
    assert.match(result.detail, /no answer within 200 ms/);
  } finally {
    await server.close();
  }
});

test("webhook refuses a URL that is not http or https", () => {
  assert.throws(() => new WebhookAdapter({ url: "file:///etc/passwd" }));
});

test("destinations come from environment settings, local store first", () => {
  const store = new JsonStore(path.join(scratchDir("dest"), "store.json"));
  assert.deepEqual(getDestinations(store, {}).map((d) => d.id), ["local"]);
  assert.deepEqual(
    getDestinations(store, { CRM_DESTINATIONS: "csv, webhook", WEBHOOK_URL: "http://127.0.0.1:9/x" }).map((d) => d.id),
    ["local", "csv", "webhook"],
  );
  assert.throws(() => getDestinations(store, { CRM_DESTINATIONS: "webhook" }), /WEBHOOK_URL/);
});
