// Stub written with the tests; implemented in the next step.
export interface FreightDateCheck {
  ok: boolean;
  why?: string;
}

export function checkFreightDate(_value: string | null, _evidence: string | null, _receivedDate: string): FreightDateCheck {
  throw new Error("not implemented");
}
