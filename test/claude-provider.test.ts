import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeProvider, DEFAULT_MODEL } from "../lib/providers/claude.ts";
import { ExtractionError } from "../lib/providers/types.ts";
import { EXTRACTION_JSON_SCHEMA } from "../lib/extraction/schema.ts";
import { SYSTEM_PROMPT, buildUserMessage } from "../lib/extraction/prompt.ts";
import { loadSampleEmails } from "../lib/emails.ts";
import { recordingsDir } from "../lib/providers/replay.ts";
import { localServer } from "./helpers.ts";

// The live path is tested two ways, neither of which calls the real API:
// 1. a mocked client object, to check the request we build and how replies are handled;
// 2. the real SDK pointed at a local stub of the Messages endpoint, to check
//    the request that actually goes over HTTP and the SDK's error mapping.

const email = loadSampleEmails().find((e) => e.id === "e01")!;
const validOutput = JSON.parse(readFileSync(path.join(recordingsDir(), "e01.json"), "utf8")).output;

function fakeMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text: JSON.stringify(validOutput) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
    ...overrides,
  };
}

function mockedClient(reply: unknown, seen: unknown[] = []): Anthropic {
  return {
    beta: {
      messages: {
        create: async (params: unknown) => {
          seen.push(params);
          return reply;
        },
      },
    },
  } as unknown as Anthropic;
}

test("builds one request with the system prompt, the email and the JSON schema", async () => {
  const seen: Record<string, unknown>[] = [];
  const provider = new ClaudeProvider({ client: mockedClient(fakeMessage(), seen) });
  await provider.extract(email);
  assert.equal(seen.length, 1);
  const req = seen[0];
  assert.equal(req.model, DEFAULT_MODEL);
  assert.equal(req.system, SYSTEM_PROMPT);
  assert.deepEqual(req.messages, [{ role: "user", content: buildUserMessage(email) }]);
  assert.deepEqual(req.output_config, { effort: "medium", format: { type: "json_schema", schema: EXTRACTION_JSON_SCHEMA } });
  assert.equal(req.fallbacks, "default");
  assert.deepEqual(req.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal("thinking" in req, false);
  assert.equal("temperature" in req, false);
});

test("a valid reply becomes an extraction, with the model that answered", async () => {
  const provider = new ClaudeProvider({ client: mockedClient(fakeMessage({ model: "claude-opus-5" })) });
  const result = await provider.extract(email);
  assert.equal(result.extraction.contact_name.value, "Dana Whitlock");
  assert.equal(result.model, "claude-opus-5");
});

const failures: [string, unknown, ExtractionError["kind"]][] = [
  ["a refusal", fakeMessage({ stop_reason: "refusal", content: [] }), "refused"],
  ["a reply cut off at max_tokens", fakeMessage({ stop_reason: "max_tokens", content: [{ type: "text", text: "{\"contact" }] }), "truncated"],
  ["a reply that is not JSON", fakeMessage({ content: [{ type: "text", text: "Sure! Here is the data." }] }), "invalid_output"],
  ["JSON in the wrong shape", fakeMessage({ content: [{ type: "text", text: JSON.stringify({ contact_name: "Dana" }) }] }), "invalid_output"],
];
for (const [label, reply, kind] of failures) {
  test(`${label} is reported as ${kind}, never passed on`, async () => {
    const provider = new ClaudeProvider({ client: mockedClient(reply) });
    await assert.rejects(provider.extract(email), (e: unknown) => e instanceof ExtractionError && e.kind === kind);
  });
}

test("through the real SDK: the HTTP request carries the key, the beta header and the schema", async () => {
  const server = await localServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json", "request-id": "req_test" });
    res.end(JSON.stringify(fakeMessage()));
  });
  try {
    const client = new Anthropic({ apiKey: "test-key-not-real", baseURL: server.url, maxRetries: 0 });
    const result = await new ClaudeProvider({ client }).extract(email);
    assert.equal(result.extraction.email.value, "dana.whitlock@fernway-gardens.example");
    assert.equal(server.requests.length, 1);
    const sent = server.requests[0];
    assert.equal(sent.method, "POST");
    assert.match(sent.url, /^\/v1\/messages/);
    // SDK 1.x sends the key as a bearer token.
    assert.equal(sent.headers.authorization, "Bearer test-key-not-real");
    assert.ok(sent.headers["anthropic-version"], "anthropic-version header is set");
    assert.match(String(sent.headers["anthropic-beta"]), /server-side-fallback-2026-07-01/);
    const body = JSON.parse(sent.body);
    assert.equal(body.model, DEFAULT_MODEL);
    assert.deepEqual(body.output_config.format.schema, EXTRACTION_JSON_SCHEMA);
    assert.equal("betas" in body, false, "betas go in the header, not the body");
  } finally {
    await server.close();
  }
});

for (const [status, pattern] of [
  [401, /API key/],
  [429, /rate limiting/],
  [500, /Claude API error 500/],
] as const) {
  test(`through the real SDK: HTTP ${status} becomes a readable error`, async () => {
    const server = await localServer((_req, res) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "test_error", message: "stub" } }));
    });
    try {
      const client = new Anthropic({ apiKey: "test-key-not-real", baseURL: server.url, maxRetries: 0 });
      await assert.rejects(new ClaudeProvider({ client }).extract(email), (e: unknown) => {
        return e instanceof ExtractionError && e.kind === "api_error" && pattern.test(e.message);
      });
    } finally {
      await server.close();
    }
  });
}
