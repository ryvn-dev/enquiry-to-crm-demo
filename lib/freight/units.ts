// Stub written with the tests; implemented in the next step.
export type ConversionStatus = "verified" | "computed" | "mismatch" | "unverifiable" | "missing";
export type ConversionIssue = "unit_missing" | "unit_ambiguous" | "number_ambiguous" | "count_unknown" | "unreadable" | "no_quote" | "mismatch";
export interface ConversionCheck {
  status: ConversionStatus;
  computed: number | null;
  model: number | null;
  working: string | null;
  problem: string | null;
  issue: ConversionIssue | null;
}
export interface WeightFigure {
  text: string;
  kg: number | null;
  perPackage: boolean;
  label: string | null;
}
export function parseAmount(_text: string): number | null {
  throw new Error("not implemented");
}
export function checkWeight(_asWritten: string | null, _modelKg: number | null, _pieces: number | null): ConversionCheck {
  throw new Error("not implemented");
}
export function checkVolume(_asWritten: string | null, _modelCbm: number | null, _pieces: number | null): ConversionCheck {
  throw new Error("not implemented");
}
export function findWeightFigures(_text: string): WeightFigure[] {
  throw new Error("not implemented");
}
