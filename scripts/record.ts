// Produces the recordings that replay mode serves.
//
// Each recording is one real model output, produced by the Claude Code CLI in
// print mode (`claude -p`) with built-in tools disabled, the same system prompt
// and the same JSON schema the live API path uses. Nothing in recordings/ is
// written by hand.
//
// Usage: npm run record -- e01 e02 ...      (or --all)
//        options: --model <id> (default claude-opus-5-5), --concurrency <n>, --force
//
// A hard cap of MAX_CALLS headless calls is enforced across all runs using
// recordings/calls.log, so re-running cannot quietly spend more.

import { spawn, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadSampleEmails, type EmailMessage } from "../lib/emails.ts";
import { EXTRACTION_JSON_SCHEMA, ExtractionSchema } from "../lib/extraction/schema.ts";
import { SYSTEM_PROMPT, buildUserMessage, promptFingerprint, sha256 } from "../lib/extraction/prompt.ts";
import { recordingsDir } from "../lib/providers/replay.ts";

const MAX_CALLS = 60;
const EFFORT = "medium";

const args = process.argv.slice(2);
const model = valueOf("--model") ?? "claude-opus-5-5";
const concurrency = Number(valueOf("--concurrency") ?? "1");
const force = args.includes("--force");
const ids = args.filter((a, i) => !a.startsWith("--") && !["--model", "--concurrency"].includes(args[i - 1] ?? ""));

function valueOf(flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function now(): string {
  return execFileSync("date", ["-u", "+%Y-%m-%dT%H:%M:%SZ"], { encoding: "utf8" }).trim();
}

const dir = recordingsDir();
mkdirSync(dir, { recursive: true });
const logFile = path.join(dir, "calls.log");

function callsSoFar(): number {
  if (!existsSync(logFile)) return 0;
  return readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim().length > 0).length;
}

const cliVersion = execFileSync("claude", ["--version"], { encoding: "utf8" }).trim().split(" ")[0];

const emails = loadSampleEmails();
const selected = args.includes("--all") ? emails : emails.filter((e) => ids.includes(e.id));
const todo = selected.filter((e) => force || !existsSync(path.join(dir, `${e.id}.json`)));
if (todo.length === 0) {
  console.log("Nothing to record.");
  process.exit(0);
}

let reserved = callsSoFar();
console.log(`Headless calls so far: ${reserved} of ${MAX_CALLS}. To record: ${todo.map((e) => e.id).join(", ")}`);

function runClaude(userMessage: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      "claude",
      [
        "-p",
        "--model", model,
        "--effort", EFFORT,
        "--system-prompt", SYSTEM_PROMPT,
        "--json-schema", JSON.stringify(EXTRACTION_JSON_SCHEMA),
        "--tools", "",
        "--output-format", "json",
        "--safe-mode",
        "--strict-mcp-config",
        "--no-session-persistence",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(userMessage);
  });
}

async function recordOne(email: EmailMessage): Promise<void> {
  if (reserved >= MAX_CALLS) {
    console.log(`${email.id}: skipped, the cap of ${MAX_CALLS} headless calls is reached`);
    return;
  }
  reserved++;
  const userMessage = buildUserMessage(email);
  const startedAt = now();
  const { code, stdout, stderr } = await runClaude(userMessage);
  let envelope: Record<string, unknown> = {};
  try {
    envelope = JSON.parse(stdout);
  } catch {
    // reported below
  }
  const structured = envelope.structured_output ?? tryParse(envelope.result);
  const check = ExtractionSchema.safeParse(structured);
  const modelsReported = Object.keys((envelope.modelUsage as Record<string, unknown>) ?? {});
  const ok = code === 0 && envelope.is_error !== true && check.success;
  appendFileSync(
    logFile,
    JSON.stringify({ at: startedAt, email_id: email.id, model_requested: model, models_reported: modelsReported, exit_code: code, ok }) + "\n",
  );
  if (!ok) {
    console.log(`${email.id}: FAILED (exit ${code}) ${check.success ? "" : "schema mismatch"} ${String(envelope.subtype ?? "")} ${stderr.slice(0, 300)}`);
    return;
  }
  const usage = envelope.usage as Record<string, unknown> | undefined;
  const fp = promptFingerprint();
  const recording = {
    email_id: email.id,
    produced: {
      how: `Claude Code CLI ${cliVersion} in print mode (claude -p), built-in tools disabled, same system prompt and JSON schema as the live API path`,
      tool: "claude -p --system-prompt <SYSTEM_PROMPT> --json-schema <EXTRACTION_JSON_SCHEMA> --tools \"\" --effort medium --output-format json --safe-mode",
      tool_version: cliVersion,
      model_requested: model,
      models_reported: modelsReported,
      effort: EFFORT,
      at: startedAt,
      duration_ms: typeof envelope.duration_ms === "number" ? envelope.duration_ms : undefined,
      usage: usage
        ? { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cache_read_input_tokens: usage.cache_read_input_tokens }
        : undefined,
    },
    fingerprint: {
      prompt_sha256: fp.promptSha256,
      schema_sha256: fp.schemaSha256,
      user_message_sha256: sha256(userMessage),
    },
    output: check.data,
  };
  writeFileSync(path.join(dir, `${email.id}.json`), JSON.stringify(recording, null, 2) + "\n");
  console.log(`${email.id}: recorded (${modelsReported.join(", ")})`);
}

function tryParse(value: unknown): unknown {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

const queue = [...todo];
await Promise.all(
  Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (next) await recordOne(next);
    }
  }),
);
console.log(`Headless calls used in total: ${callsSoFar()} of ${MAX_CALLS}.`);
