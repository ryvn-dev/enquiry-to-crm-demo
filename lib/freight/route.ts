// Stub written with the tests; implemented in the next step.
import type { FieldCheck } from "../grounding.ts";
import type { Route } from "../route.ts";
import type { FreightFieldKey } from "./schema.ts";
import type { ConversionCheck } from "./units.ts";

export const INCOTERMS_2020: readonly string[] = [];

export interface ItemCheck {
  summary: string;
  evidence: string;
  grounded: boolean;
}

export interface ConflictCheck {
  field: string;
  detail: string;
  evidence: string[];
  grounded: boolean;
}

export interface FreightRouteInput {
  fields: Record<FreightFieldKey, FieldCheck<FreightFieldKey>>;
  weight: ConversionCheck;
  volume: ConversionCheck;
  shipments: ItemCheck[];
  requirements: ItemCheck[];
  conflicts: ConflictCheck[];
  emailText: string;
  receivedDate: string;
}

export interface FreightReason {
  code: string;
  message: string;
  field?: FreightFieldKey;
}

export function decideFreightRoute(_input: FreightRouteInput): { route: Route; reasons: FreightReason[] } {
  throw new Error("not implemented");
}
