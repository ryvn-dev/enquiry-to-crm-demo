# Enquiry to CRM

Enquiry emails become CRM drafts that Claude fills in, code checks against the email, and a person approves before anything is saved.

Built by [Ryvn](https://ryvn-dev.github.io/).

## For buyers

### What it does

1. Reads an enquiry email and asks Claude for ten fields: contact name, company, email, phone, request, needed-by date, budget, urgency, language and enquiry type.
2. Claude must copy a word-for-word quote from the email for every field. Code checks that each quote is really in the email and flags any field whose quote is not.
3. Fixed rules in one tested function sort each draft into **Ready for approval**, **Needs attention** (with the reasons listed) or **Suggest discard** (spam).
4. A person sees the email with the quoted evidence highlighted next to the editable draft, and presses Approve or Reject.
5. Only Approve writes the record to the CRM store (and, if switched on, a CSV file and a webhook). Every edit is logged next to the value the model gave.

### Screenshots

Inbox with the route of each enquiry:

![Inbox](proof/screenshot-inbox-desktop.png)

Review: the email on the left with each quote tagged by field, the draft on the right with the reasons it needs attention:

![Review](proof/screenshot-review-desktop.png)

Records: what was saved, plus the audit log with the model's value next to each edit:

![Records](proof/screenshot-records-desktop.png)

The review screen at phone width (390 px): [proof/screenshot-review-phone.png](proof/screenshot-review-phone.png).
A 30 second silent walkthrough: [proof/flow.mp4](proof/flow.mp4). It is a slideshow of ten screenshots taken during one run-through, 3 seconds each.

### Measured results

`npm run eval` on the 24 sample emails, using the recorded model outputs. Full output: [proof/eval-output.txt](proof/eval-output.txt).

| Field | Correct | Rate | How compared |
|---|---|---|---|
| contact_name | 24/24 | 100.0% | exact after trimming, collapsing spaces, ignoring case |
| company | 24/24 | 100.0% | exact after trimming, collapsing spaces, ignoring case |
| email | 24/24 | 100.0% | exact, ignoring case |
| phone | 24/24 | 100.0% | same last 9 digits |
| request | 24/24 | 100.0% | every expected keyword present in the summary |
| requested_date | 23/24 | 95.8% | exact after trimming, ignoring case |
| budget | 24/24 | 100.0% | exact after removing spaces and commas, ignoring case |
| urgency | 24/24 | 100.0% | exact |
| language | 24/24 | 100.0% | primary language tag |
| enquiry_type | 24/24 | 100.0% | exact |
| request_count | 23/24 | 95.8% | number of separate requests listed |
| **all fields** | **262/264** | **99.2%** | |

| Check | Result |
|---|---|
| Field values backed by a quote found in the email | 189 of 189 (100.0%) |
| Separate-request quotes found in the email | 24 of 24 (100.0%) |
| Route matched the expected route | 24 of 24 (100.0%) |
| Routed "Ready for approval" when a person should have looked first | 0 |

The two misses:

- **e07, angry complaint:** the model listed "phone the customer back today" as a second request; the expected answer counts one. The email still went to Needs attention, as expected.
- **e18, phishing:** the model filled the needed-by date with "within 24 hours" from the phishing text; the expected answer is empty. The email was still routed to Suggest discard.

**Read these numbers with care.** There are only 24 emails. They are short, written for this demo by the same author who wrote the expected answers, and each tests one known difficulty (a forwarded chain, a typo in an address, a relative date, a prompt injection, Spanish and Traditional Chinese text, and so on). The expected answers were written before the model outputs were recorded and were not changed afterwards. A real inbox is messier, so these scores do not predict accuracy on real mail. What the set does show is that the checks and routes behave as designed on each listed case.

### What is verified and what is not

Verified on this machine:

- The replay path end to end: `npm test` runs 95 tests, all passing ([proof/test-output.txt](proof/test-output.txt)); `npm run eval` as above; `npm run build` completes with no warnings.
- The three screens and the approve, edit, reject and invalid-email paths, clicked through in a headless browser at 1440 px and 390 px width. The screenshots above come from that run.
- The routing rules were written as failing tests first ([proof/tdd-red-before-implementation.txt](proof/tdd-red-before-implementation.txt) is the red run, before the code existed).
- Nothing is written to the CRM store by extraction or routing. Tests cover approve, reject, edits logged with the model's value, a flagged draft that cannot be approved until the reviewer ticks the confirmation box, invalid edited values blocking the save, and an enquiry that can only be decided once.
- The webhook destination against a local HTTP test server: JSON body, idempotency key, HMAC signature, error status and timeout.

Not verified:

- **Live mode was never run against the real Claude API.** No API key was used. The live code is covered by unit tests with a mocked client, and by the real Anthropic SDK sending its request to a local stub server, which checks the HTTP request and the error handling. The first real call could still fail on something a stub cannot show.
- The recordings were made with the Claude Code CLI in print mode (`claude -p`), with the same system prompt, JSON schema, model and effort as the live path. They did not go through the exact Messages API request the live path makes, so live outputs may differ.
- No real CRM product is connected. The webhook was only tested against the local test server.
- Emails come from `.eml` files in `samples/`. There is no mailbox connection, no HTML email handling and no attachments.
- There is no login. The reviewer name in the audit log comes from `REVIEWER_NAME`.
- The JSON store orders writes within one Node process. It is not built for several servers writing at once.
- Tested on Node 26.12.1 only. `package.json` allows Node 22.18 or newer, the first release that runs TypeScript files directly; that was not tried.
- Accessibility was not audited.

### How to run

Needs Node 22.18 or newer (tested on 26.12.1).

```bash
npm install && npm run dev
```

Open http://localhost:3000. With no API key set, the app runs in replay mode on the recorded outputs and makes no network calls. The Reset demo button on the Records screen clears everything you saved.

Other commands:

```bash
npm test          # 95 tests
npm run eval      # accuracy, evidence and route report on the 24 samples
npm run build     # production build; then npm start
npm run typecheck
```

Optional settings, copied from `.env.example` into `.env.local`:

- `ANTHROPIC_API_KEY` switches to live mode. Each email is sent to the Claude API the first time its review screen is opened, and the answer is cached in `data/live-extractions/`. Untested against the real API, see above.
- `CRM_DESTINATIONS=csv,webhook` adds destinations after the local store. `WEBHOOK_URL` is required for the webhook; `WEBHOOK_SECRET` signs the body.
- `REVIEWER_NAME` sets the name written to the audit log.

## For developers

### Architecture

```
samples/emails/*.eml
  -> provider            replay: recordings/<id>.json   live: Claude Messages API, cached on disk
  -> zod validation      the reply must match the extraction schema
  -> lib/grounding.ts    is each quote in the email? does the value fit its quote?
  -> lib/route.ts        decideRoute(): pure function, all routing rules in one place
  -> review screen       the person edits, then Approve or Reject
  -> lib/review.ts       approveEnquiry() is the only code path that writes to a destination
  -> lib/crm/            local JSON store (always), CSV file, webhook
```

| Path | What is in it |
|---|---|
| `lib/extraction/schema.ts` | The zod schema for the ten fields plus the list of separate requests. The JSON Schema sent to the model is generated from it. |
| `lib/extraction/prompt.ts` | The system prompt, the user message (receive date plus the raw email) and the fingerprint used to detect stale recordings. |
| `lib/providers/claude.ts` | Live mode: one Messages API call with structured output (`output_config.format`), effort `medium`, server-side fallback on refusals, typed error handling, refusal and truncation checks. |
| `lib/providers/replay.ts` | Replay mode. A recording is used only if its prompt, schema and email fingerprints match the current code; otherwise it is reported as stale. |
| `lib/providers/live-cache.ts` | Sends each email to the API once and keeps the answer, keyed by the same fingerprint. |
| `lib/grounding.ts` | Quote checks. Matching ignores differences in whitespace, curly or straight quotes, dashes and `>` reply markers, and is case-sensitive. |
| `lib/route.ts`, `lib/validation.ts`, `lib/dates.ts` | The routing rules, email and phone format checks, and the date ambiguity check. |
| `lib/review.ts` | Approve, reject and reset. Builds the audit entry with the model value and the saved value for every edited field. |
| `lib/crm/` | `CrmAdapter` interface, JSON store with atomic writes, local store, CSV file and webhook destinations. |
| `lib/eval/score.ts`, `scripts/eval.ts` | How each field is compared, and the report. |
| `scripts/record.ts` | Makes recordings with `claude -p`. Keeps a log in `recordings/calls.log` and refuses to go past 60 calls in total. |
| `app/` | The three screens (Next.js App Router), the approve and reject server action, and the CSV export route. |

The routing rules, in order:

- Enquiry type is spam and its quote is in the email: **Suggest discard**.
- Otherwise **Needs attention** if any of these hold, with every reason that applies listed: contact name, email, request or enquiry type is missing; a field's quote is not in the email, or an email address or phone number does not appear in its own quote; the email address fails the format check; the phone number does not have 10 to 15 digits; the email holds more than one separate request; the needed-by date is relative ("next Friday") or can be read two ways ("04/12"); the email contains text addressed to an AI system.
- Otherwise **Ready for approval**. A person still has to press Approve.

How the recordings were made: 25 headless calls on 2026-12-01 between 06:53 and 06:55 UTC, all with `claude-opus-5-5` at effort `medium`. The first call failed because the CLI rejected a `$schema` key in the JSON Schema; after that fix, 24 calls succeeded, one per email. Every call is listed in `recordings/calls.log`, and each recording stores the command, CLI version, model, time and fingerprints. Nothing in `recordings/` was written by hand.

### How to add a destination

1. Write a class in `lib/crm/` that implements `CrmAdapter` (`id`, `label`, `write(record)`). Return `{ ok: false, detail }` on failure instead of throwing.
2. Add it to `getDestinations()` in `lib/crm/destinations.ts` behind a name in `CRM_DESTINATIONS`, reading its settings from environment variables.
3. Test it against a local server, as `test/adapters.test.ts` does for the webhook.

The local store always comes first and is the system of record. If it fails, nothing is marked as approved. If a later destination fails, the record stays saved and the failure is shown in the audit log.

### How to add a field

1. Add it to `ExtractionSchema`, `FIELD_KEYS` and `FIELD_LABELS` in `lib/extraction/schema.ts`, with a description the model will read. Add a rule to the system prompt if the field needs one.
2. Add it to `CrmRecord`, `RECORD_FIELD_FOR` and `CSV_COLUMNS` in `lib/crm/`.
3. If it should affect routing, add the rule to `decideRoute()` and write the test first in `test/route.test.ts`.
4. Add the expected value to each case in `samples/expected.json` and a comparison rule in `lib/eval/score.ts`.
5. Make new recordings (`npm run record -- --all --force`, which needs the Claude Code CLI). Changing the prompt or schema changes the fingerprint, and replay refuses the old recordings until then.
