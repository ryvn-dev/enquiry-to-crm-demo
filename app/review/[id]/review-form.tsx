"use client";

import { startTransition, useActionState, useState, type FormEvent, type KeyboardEvent } from "react";
import { decide, type DecideState } from "../../actions.ts";
import type { FieldKey } from "../../../lib/extraction/schema.ts";
import type { FieldStatus } from "../../../lib/grounding.ts";
import type { Route } from "../../../lib/route.ts";

export interface FieldView {
  key: FieldKey;
  label: string;
  value: string;
  status: FieldStatus;
  evidence: string | null;
  problem: string | null;
  flagged: boolean;
  wide: boolean;
  kind: "text" | "textarea" | "select";
  options?: { value: string; label: string }[];
}

const CHIP: Record<FieldStatus, string> = {
  grounded: "In email",
  ungrounded: "Not backed by email",
  missing: "Not stated",
};

function FieldNote({ field, original, current }: { field: FieldView; original: string; current: string }) {
  const changed = current.trim() !== original.trim();
  return (
    <div className="field-note">
      {changed && (
        <div className="field-was">
          Edited. Model value: {original === "" ? "not set" : <q>{field.options?.find((o) => o.value === original)?.label ?? original}</q>}
        </div>
      )}
      {field.status === "ungrounded" && <div className="field-problem">{field.problem}</div>}
      {field.evidence ? (
        <div>
          Evidence: <q>{field.evidence}</q>
        </div>
      ) : (
        field.status === "missing" && <div>The email does not say.</div>
      )}
    </div>
  );
}

export function ReviewForm(props: {
  id: string;
  route: Route;
  reasons: string[];
  requests: string[];
  fields: FieldView[];
  sourceLine: string;
}) {
  const [state, action, pending] = useActionState<DecideState, FormData>(decide, { error: null });
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(props.fields.map((f) => [f.key, f.value])));
  const [acknowledged, setAcknowledged] = useState(false);
  const needsAck = props.route !== "ready_for_approval";
  const edits = props.fields.filter((f) => (values[f.key] ?? "").trim() !== f.value.trim()).length;

  // Enter in a single-line input must not approve the record by accident.
  function blockEnter(e: KeyboardEvent<HTMLFormElement>) {
    const t = e.target as HTMLElement;
    if (e.key === "Enter" && t.tagName === "INPUT" && (t as HTMLInputElement).type !== "checkbox") e.preventDefault();
  }

  // Submitted by hand rather than with <form action>, because React resets a
  // form after an action and that would untick the checkbox when the server
  // refuses a save. The reviewer's edits and tick stay as they were.
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(e.currentTarget, submitter);
    startTransition(() => action(data));
  }

  return (
    <section className="card" aria-label="CRM draft">
      <div className="card-head">
        <h2>CRM draft</h2>
        <span className="decide-hint">{edits > 0 ? `${edits} field${edits === 1 ? "" : "s"} edited` : "Not saved yet"}</span>
      </div>
      <form onSubmit={submit} onKeyDown={blockEnter} className="card-body">
        <input type="hidden" name="id" value={props.id} />

        {props.route === "ready_for_approval" ? (
          <div className="reasons reasons-ready">
            <strong>Ready for approval</strong>
            Every field is backed by a quote from the email and passes the format checks.
          </div>
        ) : (
          <div className={`reasons${props.route === "suggest_discard" ? " reasons-discard" : ""}`}>
            <strong>{props.route === "suggest_discard" ? "The rules suggest discarding this email" : "Check before approving"}</strong>
            <ul>
              {props.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="fields">
          {props.fields.map((f) => {
            const current = values[f.key] ?? "";
            const changed = current.trim() !== f.value.trim();
            const common = {
              id: `f-${f.key}`,
              name: f.key,
              value: current,
              className: `${f.kind === "select" ? "select" : f.kind === "textarea" ? "textarea" : "input"}${changed ? " input-changed" : ""}`,
              onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.key]: e.target.value })),
            };
            return (
              <div key={f.key} className={`field${f.wide ? " field-wide" : ""}${f.flagged ? " field-flagged" : ""}`}>
                <label className="field-label" htmlFor={`f-${f.key}`}>
                  {f.label}
                  <span className={`chip chip-${f.status}`}>{CHIP[f.status]}</span>
                </label>
                {f.kind === "select" ? (
                  <select {...common}>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.kind === "textarea" ? (
                  <textarea {...common} rows={3} />
                ) : (
                  <input {...common} type="text" placeholder="Not set" autoComplete="off" spellCheck={false} />
                )}
                <FieldNote field={f} original={f.value} current={current} />
              </div>
            );
          })}
        </div>

        {props.requests.length > 1 && (
          <div className="requests">
            <h3>{props.requests.length} separate requests in this email</h3>
            <ol>
              {props.requests.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ol>
          </div>
        )}

        <div className="decide">
          {needsAck && (
            <label className="ack">
              <input type="checkbox" name="acknowledged" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              <span>
                {props.route === "suggest_discard"
                  ? "I have checked this email and it is a real enquiry."
                  : "I have checked the flagged items and corrected the draft where needed."}
              </span>
            </label>
          )}
          {state.error && (
            <div className="form-error" role="alert">
              {state.error}
            </div>
          )}
          <div className="decide-row">
            <button
              type="submit"
              name="decision"
              value="approve"
              className={`btn ${props.route === "suggest_discard" ? "btn-secondary" : "btn-primary"}`}
              disabled={pending || (needsAck && !acknowledged)}
            >
              {pending ? "Saving…" : "Approve and save to CRM"}
            </button>
            <input className="input" name="note" placeholder="Reason for rejecting (optional)" aria-label="Reason for rejecting" />
            <button type="submit" name="decision" value="reject" className="btn btn-danger" disabled={pending}>
              Reject
            </button>
          </div>
          <div className="decide-hint">Nothing is written to the CRM until you press Approve. {props.sourceLine}</div>
        </div>
      </form>
    </section>
  );
}
