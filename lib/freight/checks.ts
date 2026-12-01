// Stub written with the tests; implemented in the next step.
import type { FieldCheck } from "../grounding.ts";
import type { FreightFieldKey } from "./schema.ts";

export function checkFreightField(_key: FreightFieldKey, _value: string | null, _evidence: string | null, _emailText: string): FieldCheck<FreightFieldKey> {
  throw new Error("not implemented");
}
