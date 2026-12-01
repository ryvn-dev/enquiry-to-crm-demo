"use client";

import { startTransition, useActionState, useState, type FormEvent, type KeyboardEvent } from "react";
import { decideFreight, type FreightDecideState } from "../actions.ts";
import type { Route } from "../../../lib/route.ts";

export type ChipTone = "grounded" | "ungrounded" | "missing";

export interface FreightFieldView {
  key: string;
  label: string;
  value: string;
  chip: { tone: ChipTone; text: string };
  /** The quote from the email, for fields that have one. */
  evidence: string | null;
  /** Why the field is not trusted, if it is not. */
  problem: string | null;
  /** For kg and CBM: the code's arithmetic on the quoted figure. */
  working: string | null;
  /** For kg and CBM: what the model proposed, and whether it was used. */
  modelNote: string | null;
  /** Text shown when there is no quote, for example "The email does not say." */
  empty: string | null;
  flagged: boolean;
  wide: boolean;
  placeholder: string;
  kind: "text" | "number" | "select";
  options?: { value: string; label: string }[];
}

export interface FieldGroup {
  title: string;
  fields: FreightFieldView[];
}

export interface ListItemView {
  label: string;
  text: string;
  evidence: string[];
  grounded: boolean;
}

function FieldNote({ field, current }: { field: FreightFieldView; current: string }) {
  const changed = current.trim() !== field.value.trim();
  const shownOriginal = field.options?.find((o) => o.value === field.value)?.label ?? field.value;
  return (
    <div className="field-note">
      {changed && <div className="field-was">Edited. Draft value: {field.value === "" ? "not set" : <q>{shownOriginal}</q>}</div>}
      {field.problem && <div className="field-problem">{field.problem}</div>}
      {field.working && (
        <div className="working">
          <span className="working-label">Code&apos;s arithmetic</span> {field.working}
        </div>
      )}
      {field.modelNote && <div>{field.modelNote}</div>}
      {field.evidence ? (
        <div>
          Evidence: <q>{field.evidence}</q>
        </div>
      ) : (
        field.empty && <div>{field.empty}</div>
      )}
    </div>
  );
}

function ItemList({ title, items }: { title: string; items: ListItemView[] }) {
  if (items.length === 0) return null;
  return (
    <div className="requests">
      <h3>{title}</h3>
      <ol>
        {items.map((item, i) => (
          <li key={i}>
            {item.label && <strong className="item-label">{item.label}</strong>} {item.text}
            {!item.grounded && <span className="chip chip-ungrounded item-chip">Not backed by email</span>}
            {item.evidence.map((q, j) => (
              <div key={j} className="field-note">
                Evidence: <q>{q}</q>
              </div>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function FreightForm(props: {
  id: string;
  route: Route;
  reasons: string[];
  groups: FieldGroup[];
  shipments: ListItemView[];
  requirements: ListItemView[];
  conflicts: ListItemView[];
  sourceLine: string;
}) {
  const all = props.groups.flatMap((g) => g.fields);
  const [state, action, pending] = useActionState<FreightDecideState, FormData>(decideFreight, { error: null });
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(all.map((f) => [f.key, f.value])));
  const [acknowledged, setAcknowledged] = useState(false);
  const needsAck = props.route !== "ready_for_approval";
  const edits = all.filter((f) => (values[f.key] ?? "").trim() !== f.value.trim()).length;

  // Enter in a single-line input must not approve the record by accident.
  function blockEnter(e: KeyboardEvent<HTMLFormElement>) {
    const t = e.target as HTMLElement;
    if (e.key === "Enter" && t.tagName === "INPUT" && (t as HTMLInputElement).type !== "checkbox") e.preventDefault();
  }

  // Submitted by hand so a refused save keeps the reviewer's edits and tick (see the general review form).
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(e.currentTarget, submitter);
    startTransition(() => action(data));
  }

  return (
    <section className="card" aria-label="Quote request draft">
      <div className="card-head">
        <h2>Quote request draft</h2>
        <span className="decide-hint">{edits > 0 ? `${edits} field${edits === 1 ? "" : "s"} edited` : "Not saved yet"}</span>
      </div>
      <form onSubmit={submit} onKeyDown={blockEnter} className="card-body">
        <input type="hidden" name="id" value={props.id} />

        {props.route === "ready_for_approval" ? (
          <div className="reasons reasons-ready">
            <strong>Ready for approval</strong>
            Every value is backed by a quote from the email, the code re-did every unit conversion, and no rule raised a flag.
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
          {props.groups.map((g) => (
            <div key={g.title} className="field-group">
              <h3 className="field-group-title">{g.title}</h3>
              {g.fields.map((f) => {
                const current = values[f.key] ?? "";
                const changed = current.trim() !== f.value.trim();
                const common = {
                  id: `f-${f.key}`,
                  name: f.key,
                  value: current,
                  className: `${f.kind === "select" ? "select" : "input"}${changed ? " input-changed" : ""}`,
                  onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.key]: e.target.value })),
                };
                return (
                  <div key={f.key} className={`field${f.wide ? " field-wide" : ""}${f.flagged ? " field-flagged" : ""}`}>
                    <label className="field-label" htmlFor={`f-${f.key}`}>
                      {f.label}
                      <span className={`chip chip-${f.chip.tone}`}>{f.chip.text}</span>
                    </label>
                    {f.kind === "select" ? (
                      <select {...common}>
                        {f.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        {...common}
                        type="text"
                        inputMode={f.kind === "number" ? "decimal" : undefined}
                        placeholder={f.placeholder}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    )}
                    <FieldNote field={f} current={current} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <ItemList title={props.shipments.length > 1 ? `${props.shipments.length} separate shipments in this email` : "Shipment"} items={props.shipments} />
        <ItemList title="Special requirements" items={props.requirements} />
        <ItemList title="Conflicting figures reported" items={props.conflicts} />

        <div className="decide">
          {needsAck && (
            <label className="ack">
              <input type="checkbox" name="acknowledged" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              <span>
                {props.route === "suggest_discard"
                  ? "I have checked this email and it is a real quote request."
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
              {pending ? "Saving…" : "Approve quote request"}
            </button>
            <input className="input" name="note" placeholder="Reason for rejecting (optional)" aria-label="Reason for rejecting" />
            <button type="submit" name="decision" value="reject" className="btn btn-danger" disabled={pending}>
              Reject
            </button>
          </div>
          <div className="decide-hint">Nothing is saved until you press Approve. {props.sourceLine}</div>
        </div>
      </form>
    </section>
  );
}
