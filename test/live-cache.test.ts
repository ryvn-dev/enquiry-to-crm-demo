import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadSampleEmails, parseEmail } from "../lib/emails.ts";
import { CachingProvider } from "../lib/providers/live-cache.ts";
import { recordingsDir } from "../lib/providers/replay.ts";
import type { ExtractionProvider, ExtractionResult } from "../lib/providers/types.ts";
import { scratchDir } from "./helpers.ts";

const email = loadSampleEmails().find((e) => e.id === "e01")!;
const output = JSON.parse(readFileSync(path.join(recordingsDir(), "e01.json"), "utf8")).output;

function countingProvider(): ExtractionProvider & { calls: number } {
  const p = {
    mode: "live" as const,
    calls: 0,
    async extract(): Promise<ExtractionResult> {
      p.calls++;
      await new Promise((r) => setTimeout(r, 20));
      return { extraction: output, model: "claude-opus-5-5", producedAt: "2026-12-01T00:00:00.000Z", how: "test" };
    },
  };
  return p;
}

test("the live path calls the API once per email and serves repeats from disk", async () => {
  const inner = countingProvider();
  const cache = new CachingProvider(inner, scratchDir("live-cache"));
  assert.equal(cache.peek(email), null);
  await cache.extract(email);
  await cache.extract(email);
  assert.equal(inner.calls, 1);
  assert.equal(cache.peek(email)?.model, "claude-opus-5-5");
});

test("two requests for the same email at the same time make one call", async () => {
  const inner = countingProvider();
  const cache = new CachingProvider(inner, scratchDir("live-cache-concurrent"));
  await Promise.all([cache.extract(email), cache.extract(email), cache.extract(email)]);
  assert.equal(inner.calls, 1);
});

test("a changed email is sent again instead of reusing the old answer", async () => {
  const inner = countingProvider();
  const cache = new CachingProvider(inner, scratchDir("live-cache-changed"));
  await cache.extract(email);
  const edited = parseEmail("e01", email.raw.replace("£350", "£400"));
  assert.equal(cache.peek(edited), null);
  await cache.extract(edited);
  assert.equal(inner.calls, 2);
});

test("a corrupt cache file is ignored", async () => {
  const dir = scratchDir("live-cache-corrupt");
  writeFileSync(path.join(dir, "e01.json"), JSON.stringify({ fingerprint: {}, result: { extraction: { contact_name: "x" } } }));
  const cache = new CachingProvider(countingProvider(), dir);
  assert.equal(cache.peek(email), null);
});
