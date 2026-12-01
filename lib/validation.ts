// Deterministic format checks. These say whether a value is usable in a CRM,
// not whether the mailbox or the phone line exists.

const EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

export function isValidEmail(value: string): boolean {
  const v = value.trim();
  if (v.length > 254 || v.includes("..")) return false;
  return EMAIL_PATTERN.test(v);
}

/**
 * A phone number must contain 10 to 15 digits once formatting, a leading "+"
 * and an extension are removed. 10 is the shortest full national number with
 * area code in the UK and North America; 15 is the E.164 maximum.
 * Only digits, spaces, "+", "-", ".", "/" and brackets are allowed around them.
 */
export function isValidPhone(value: string): boolean {
  const withoutExtension = value.replace(/\s*(?:ext\.?|extension|x)\s*\d{1,6}\s*$/i, "");
  if (!/^\+?[\d\s().\-/]+$/.test(withoutExtension.trim())) return false;
  const count = withoutExtension.replace(/\D/g, "").length;
  return count >= 10 && count <= 15;
}
