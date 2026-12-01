// Unit checks for the freight scenario. The model proposes a total in kg and
// in cubic metres; this code reads the quoted figure again, does the
// arithmetic itself and only trusts the model's number when the two agree.
// A figure the code cannot read (no unit, "tons", "1.850") is never trusted.

export type ConversionStatus =
  /** The model's number matches the code's arithmetic on the quoted figure. */
  | "verified"
  /** The model gave no number; the code worked it out from the quoted figure. */
  | "computed"
  /** The model's number differs from the code's arithmetic. */
  | "mismatch"
  /** The code could not work the figure out, so the model's number is not trusted. */
  | "unverifiable"
  /** No figure in the email. */
  | "missing";

export type ConversionIssue = "unit_missing" | "unit_ambiguous" | "number_ambiguous" | "count_unknown" | "unreadable" | "no_quote" | "mismatch";

export interface ConversionCheck {
  status: ConversionStatus;
  /** The code's own result (kg or m³), or null when it could not work one out. */
  computed: number | null;
  /** What the model gave. */
  model: number | null;
  /** The arithmetic in words, for the reviewer. */
  working: string | null;
  problem: string | null;
  issue: ConversionIssue | null;
}

export const KG_PER_LB = 0.45359237;
export const KG_PER_TONNE = 1000;
export const M_PER_INCH = 0.0254;
export const M_PER_FOOT = 0.3048;
export const M3_PER_CUBIC_FOOT = 0.028316846592;

/** How far the model's kg may be from the code's: 1 kg or 0.5 %, whichever is larger (rounding only). */
export function weightTolerance(kg: number): number {
  return Math.max(1, Math.abs(kg) * 0.005);
}

/** How far the model's CBM may be from the code's: 0.01 m³ or 1 %, whichever is larger (rounding only). */
export function volumeTolerance(cbm: number): number {
  return Math.max(0.01, Math.abs(cbm) * 0.01);
}

const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?`;

/**
 * Reads a written amount. "18,500" is 18500 and "1,5" is 1.5. A dot followed by
 * exactly three digits ("1.850") is a thousands separator in much of Europe
 * and a decimal point in English, so it is not read at all (null).
 */
export function parseAmount(text: string): number | null {
  const t = text.trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ""));
  if (/^\d+,\d{1,2}$/.test(t)) return Number(t.replace(",", "."));
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(t)) return null;
  if (/^\d+(?:\.\d+)?$/.test(t)) return Number(t);
  return null;
}

/** "1197.4836" -> "1,197.48" with at most `decimals` decimals and no trailing zeros. */
export function formatAmount(n: number, decimals = 2): string {
  const factor = 10 ** decimals;
  const rounded = Math.round(n * factor) / factor;
  const [whole, fraction] = String(Math.abs(rounded)).split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${rounded < 0 ? "-" : ""}${withCommas}${fraction ? `.${fraction}` : ""}`;
}

const PACKAGE_WORDS = String.raw`pallets?|plts?|pieces?|pcs?|cartons?|ctns?|crates?|boxes|box|cases?|skids?|packages?|pkgs?|drums?|bags?|units?|items?|containers?|cntrs?`;
const PER_AFTER = new RegExp(String.raw`^\s*,?\s*(?:each\b|ea\b|apiece\b|per\s+(?:${PACKAGE_WORDS})\b|\/\s*(?:${PACKAGE_WORDS})\b)`, "i");
/**
 * "each carton" or "per pallet" earlier on the same line, not followed by "total".
 * A bare "each" after dimensions ("120x80x180 cm each, 1,120 kg") belongs to the dimensions.
 */
const PER_BEFORE = new RegExp(String.raw`\b(?:each|per)\s+(?:${PACKAGE_WORDS})\b(?![^\n]*\btotal\b)[^\n]*$`, "i");
/** "total" straight after the figure ("2,100 kg in total", "1,120 kg total"). */
const TOTAL_AFTER = /^\s*,?\s*(?:in\s+)?total\b/i;

function lineBefore(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  return text.slice(start, index);
}

function lineAfter(text: string, index: number): string {
  const end = text.indexOf("\n", index);
  return text.slice(index, end === -1 ? undefined : end);
}

// ---------------------------------------------------------------------------
// Weight

type WeightUnit = "kg" | "lb" | "t";

const WEIGHT_UNIT = String.raw`kilogrammes?|kilograms?|kilos?|kgs?|pounds?|lbs?|tonnes?|metric\s+tons?|tons?|tns?|mt|t`;
const WEIGHT_FIGURE = new RegExp(String.raw`(?<![\w.,])(${NUM})\s*(${WEIGHT_UNIT})(?![a-z])`, "gi");
const WEIGHT_LABEL = /(?:\b(net|nett|tare|max|maximum|limit|capacity|payload)\b|\b(up to)\b|\b(n\.\s?w\.))[^\n\d]{0,20}$/i;

function weightUnit(written: string): WeightUnit | null {
  const u = written.toLowerCase().replace(/\s+/g, " ");
  if (/^(?:kilogrammes?|kilograms?|kilos?|kgs?)$/.test(u)) return "kg";
  if (/^(?:pounds?|lbs?)$/.test(u)) return "lb";
  if (/^(?:tonnes?|metric tons?|mt|t)$/.test(u)) return "t";
  return null; // "ton", "tons", "tn": metric, short or long
}

const KG_PER: Record<WeightUnit, number> = { kg: 1, lb: KG_PER_LB, t: KG_PER_TONNE };

export interface WeightFigure {
  /** The figure as written, for example "1,850 kg". */
  text: string;
  amount: number | null;
  unit: WeightUnit | null;
  /** The figure in kg, or null if the amount or unit cannot be read. */
  kg: number | null;
  /** Written as a weight per package ("350 kg each"). */
  perPackage: boolean;
  /** "net", "tare" or "limit" when the figure is not a gross weight. */
  label: string | null;
}

/** Every weight written in a piece of text, read the same way as the quoted gross weight. */
export function findWeightFigures(text: string): WeightFigure[] {
  const figures: WeightFigure[] = [];
  for (const m of text.matchAll(WEIGHT_FIGURE)) {
    const at = m.index ?? 0;
    const amount = parseAmount(m[1]);
    const unit = weightUnit(m[2]);
    const before = lineBefore(text, at);
    const after = lineAfter(text, at + m[0].length);
    const labelMatch = WEIGHT_LABEL.exec(before);
    let label: string | null = null;
    if (labelMatch) {
      const word = (labelMatch[1] ?? labelMatch[2] ?? labelMatch[3] ?? "").toLowerCase();
      label = word.startsWith("n") ? "net" : word === "tare" ? "tare" : "limit";
    }
    figures.push({
      text: m[0],
      amount,
      unit,
      kg: amount !== null && unit !== null ? amount * KG_PER[unit] : null,
      perPackage: !TOTAL_AFTER.test(after) && (PER_AFTER.test(after) || PER_BEFORE.test(before)),
      label,
    });
  }
  return figures;
}

function result(
  status: ConversionStatus,
  computed: number | null,
  model: number | null,
  working: string | null,
  issue: ConversionIssue | null,
  problem: string | null,
): ConversionCheck {
  return { status, computed, model, working, problem, issue };
}

function compare(computed: number, model: number | null, working: string, tolerance: number, unit: string, decimals: number): ConversionCheck {
  if (model === null) return result("computed", computed, null, working, null, null);
  if (Math.abs(model - computed) <= tolerance) return result("verified", computed, model, working, null, null);
  return result(
    "mismatch",
    computed,
    model,
    working,
    "mismatch",
    `the model gave ${formatAmount(model, decimals)} ${unit}, but the quoted figure works out to ${formatAmount(computed, decimals)} ${unit}`,
  );
}

function weightWorking(f: WeightFigure, pieces: number | null, total: number): string {
  const amount = formatAmount(f.amount ?? 0, 3);
  const unitName = f.unit === "lb" ? "lb" : f.unit === "t" ? "t" : "kg";
  const factor = f.unit === "lb" ? ` × ${KG_PER_LB} kg/lb` : f.unit === "t" ? " × 1,000 kg/t" : "";
  const count = f.perPackage ? ` × ${pieces} packages` : "";
  if (!factor && !count) return `${amount} kg`;
  return `${amount} ${unitName}${factor}${count} = ${formatAmount(total, 2)} kg`;
}

/**
 * Checks the model's kg against the weight quoted from the email.
 * pieces is the package count, used when the weight is given per package.
 */
export function checkWeight(asWritten: string | null, modelKg: number | null, pieces: number | null): ConversionCheck {
  if (asWritten === null || asWritten.trim() === "") {
    if (modelKg === null) return result("missing", null, null, null, null, null);
    return result("unverifiable", null, modelKg, null, "no_quote", `the model gave ${formatAmount(modelKg)} kg without quoting a weight from the email`);
  }
  const figures = findWeightFigures(asWritten);
  if (figures.length === 0) {
    if (/\d/.test(asWritten)) {
      return result("unverifiable", null, modelKg, null, "unit_missing", `"${asWritten}" has no weight unit, so it could be kg or lb`);
    }
    return result("unverifiable", null, modelKg, null, "unreadable", `no weight figure the code can read in "${asWritten}"`);
  }
  const totals: number[] = [];
  let first: WeightFigure | null = null;
  for (const f of figures) {
    if (f.unit === null) {
      return result(
        "unverifiable",
        null,
        modelKg,
        null,
        "unit_ambiguous",
        `"${f.text}": tons can be metric tonnes (1,000 kg), US short tons (907.2 kg) or long tons (1,016 kg)`,
      );
    }
    if (f.amount === null) {
      return result("unverifiable", null, modelKg, null, "number_ambiguous", `"${f.text}": the dot could be a decimal point or a thousands separator`);
    }
    if (f.perPackage) {
      if (pieces === null) {
        return result("unverifiable", null, modelKg, null, "count_unknown", `"${f.text}" is per package, but the number of packages is not known`);
      }
      totals.push((f.kg ?? 0) * pieces);
    } else {
      totals.push(f.kg ?? 0);
    }
    first ??= f;
  }
  const computed = totals[0];
  const disagree = totals.find((t) => Math.abs(t - computed) > weightTolerance(computed));
  if (disagree !== undefined) {
    return result(
      "mismatch",
      computed,
      modelKg,
      null,
      "mismatch",
      `the figures in the quote do not agree: ${formatAmount(computed)} kg and ${formatAmount(disagree)} kg`,
    );
  }
  return compare(computed, modelKg, weightWorking(first!, pieces, computed), weightTolerance(computed), "kg", 2);
}

// ---------------------------------------------------------------------------
// Volume

type LengthUnit = "mm" | "cm" | "m" | "in" | "ft";
const M_PER: Record<LengthUnit, number> = { mm: 0.001, cm: 0.01, m: 1, in: M_PER_INCH, ft: M_PER_FOOT };

const LEN_UNIT = String.raw`mm|cm|m|inches|inch|in|ft|feet|"|''`;
const TERM = String.raw`(?:${NUM})(?:\s*(?:${LEN_UNIT})(?![a-z]))?`;
const DIM_CHAIN = new RegExp(String.raw`(?<![\w.,])${TERM}(?:\s*[x×*]\s*${TERM}){2,3}`, "gi");
const DIM_TERM = new RegExp(String.raw`(${NUM})(?:\s*(${LEN_UNIT})(?![a-z]))?`, "gi");
const COUNT_BEFORE = new RegExp(String.raw`(\d+)\s*(?:x\s*)?(?:${PACKAGE_WORDS})\b(?!.*\d+\s*(?:x\s*)?(?:${PACKAGE_WORDS})\b)`, "is");
const COUNT_AT = /(\d+)\s*@\s*$/;

const VOL_UNIT = String.raw`cbm|m3|m³|cu\.?\s?m|cubic\s+met(?:er|re)s?|cft|cu\.?\s?ft\.?|cubic\s+f(?:ee|oo)t|ft3|ft³`;
const VOL_FIGURE = new RegExp(String.raw`(?<![\w.,])(${NUM})\s*(${VOL_UNIT})(?![a-z])`, "gi");

function lengthUnit(written: string | undefined): LengthUnit | null {
  if (!written) return null;
  const u = written.toLowerCase();
  if (u === "mm" || u === "cm" || u === "m") return u;
  if (u === "in" || u === "inch" || u === "inches" || u === '"' || u === "''") return "in";
  if (u === "ft" || u === "feet") return "ft";
  return null;
}

interface VolumePart {
  total: number;
  working: string;
}

type PartOrIssue = VolumePart | { issue: ConversionIssue; problem: string };

function dimensionPart(chainText: string, segmentBefore: string, pieces: number | null, groups: number): PartOrIssue {
  const terms = [...chainText.matchAll(DIM_TERM)].map((t) => ({ amount: parseAmount(t[1]), unit: lengthUnit(t[2]) }));
  let count: number | null = null;
  let dims = terms;
  if (terms.length === 4) {
    count = terms[0].amount;
    dims = terms.slice(1);
  }
  if (dims.some((d) => d.amount === null)) {
    return { issue: "number_ambiguous", problem: `"${chainText}": a number could be read two ways` };
  }
  const lastUnit = [...dims].reverse().find((d) => d.unit !== null)?.unit ?? null;
  if (lastUnit === null) {
    return { issue: "unit_missing", problem: `"${chainText}" has no unit, so it could be cm or inches` };
  }
  if (count === null) {
    const explicit = COUNT_BEFORE.exec(segmentBefore) ?? COUNT_AT.exec(segmentBefore);
    if (explicit) count = Number(explicit[1]);
  }
  if (count === null) {
    // Dimensions are the size of one package ("each" or not); the count must come from somewhere.
    if (groups > 1 || pieces === null) {
      return { issue: "count_unknown", problem: `"${chainText}" is the size of one package, but the number of packages is not known` };
    }
    count = pieces;
  }
  const metres = dims.map((d) => (d.amount ?? 0) * M_PER[d.unit ?? lastUnit]);
  const each = metres[0] * metres[1] * metres[2];
  const total = each * count;
  const shown = dims.map((d) => formatAmount(d.amount ?? 0, 3)).join(" × ");
  const unitNames = new Set(dims.map((d) => d.unit ?? lastUnit));
  const unitShown = unitNames.size === 1 ? ` ${lastUnit}` : "";
  const factor = lastUnit === "in" ? " (1 in = 0.0254 m)" : lastUnit === "ft" ? " (1 ft = 0.3048 m)" : "";
  return { total, working: `${count} × (${shown}${unitShown} = ${formatAmount(each, 4)} m³${factor}) = ${formatAmount(total, 3)} m³` };
}

function volumeFigurePart(m: RegExpMatchArray, after: string, pieces: number | null): PartOrIssue {
  const amount = parseAmount(m[1]);
  if (amount === null) return { issue: "number_ambiguous", problem: `"${m[0]}": the dot could be a decimal point or a thousands separator` };
  const cubicFeet = /f(?:ee|oo)?t|cft/i.test(m[2]);
  const each = cubicFeet ? amount * M3_PER_CUBIC_FOOT : amount;
  let count = 1;
  if (PER_AFTER.test(after)) {
    if (pieces === null) return { issue: "count_unknown", problem: `"${m[0]}" is per package, but the number of packages is not known` };
    count = pieces;
  }
  const total = each * count;
  const base = cubicFeet ? `${formatAmount(amount, 3)} cu ft × ${M3_PER_CUBIC_FOOT} m³/cu ft` : `${formatAmount(amount, 3)} m³`;
  const working = count === 1 ? (cubicFeet ? `${base} = ${formatAmount(total, 3)} m³` : `${formatAmount(total, 3)} m³ as written`) : `${base} × ${count} packages = ${formatAmount(total, 3)} m³`;
  return { total, working };
}

/**
 * Checks the model's CBM against the volume or dimensions quoted from the email.
 * Dimensions are taken as the size of one package; the package count comes from
 * the quote ("2 pallets 120x80x150 cm") or, failing that, from pieces.
 */
export function checkVolume(asWritten: string | null, modelCbm: number | null, pieces: number | null): ConversionCheck {
  if (asWritten === null || asWritten.trim() === "") {
    if (modelCbm === null) return result("missing", null, null, null, null, null);
    return result("unverifiable", null, modelCbm, null, "no_quote", `the model gave ${formatAmount(modelCbm, 3)} m³ without quoting a volume from the email`);
  }
  const text = asWritten;
  const chains = [...text.matchAll(DIM_CHAIN)];
  const parts: PartOrIssue[] = [];
  let previousEnd = 0;
  chains.forEach((c) => {
    const start = c.index ?? 0;
    const end = start + c[0].length;
    parts.push(dimensionPart(c[0], text.slice(previousEnd, start), pieces, chains.length));
    previousEnd = end;
  });
  const dimTotalIndex = parts.length;
  for (const m of text.matchAll(VOL_FIGURE)) {
    const end = (m.index ?? 0) + m[0].length;
    parts.push(volumeFigurePart(m, lineAfter(text, end), pieces));
  }
  if (parts.length === 0) {
    return result("unverifiable", null, modelCbm, null, "unreadable", `no dimensions or volume the code can read in "${asWritten}"`);
  }
  const problem = parts.find((p): p is { issue: ConversionIssue; problem: string } => "issue" in p);
  if (problem) return result("unverifiable", null, modelCbm, null, problem.issue, problem.problem);
  const ok = parts as VolumePart[];
  // Dimension groups add up to one total; a stated volume is a second reading of that total.
  const fromDims = ok.slice(0, dimTotalIndex);
  const fromStated = ok.slice(dimTotalIndex);
  const readings: { total: number; working: string }[] = [];
  if (fromDims.length > 0) {
    const total = fromDims.reduce((s, p) => s + p.total, 0);
    readings.push({ total, working: fromDims.length === 1 ? fromDims[0].working : `${fromDims.map((p) => p.working).join(" + ")} = ${formatAmount(total, 3)} m³` });
  }
  for (const p of fromStated) readings.push(p);
  const computed = readings[0].total;
  const disagree = readings.find((r) => Math.abs(r.total - computed) > volumeTolerance(computed));
  if (disagree) {
    return result(
      "mismatch",
      computed,
      modelCbm,
      null,
      "mismatch",
      `the figures in the quote do not agree: ${formatAmount(computed, 3)} m³ and ${formatAmount(disagree.total, 3)} m³`,
    );
  }
  return compare(computed, modelCbm, readings[0].working, volumeTolerance(computed), "m³", 3);
}
