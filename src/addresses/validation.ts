/** Shared FR/IE address validation (backend source of truth).
 * Frontend mirrors this in public/address.js — keep the regexes in sync. */

export type CountryCode = "FR" | "IE" | "OTHER" | "";

export function normalizeCountry(input: unknown): CountryCode {
  if (typeof input !== "string") return "";
  const v = input.trim().toLowerCase();
  if (!v) return "";
  if (["fr", "fra", "france", "republique francaise", "république française"].includes(v))
    return "FR";
  if (["ie", "irl", "irlande", "ireland", "eire", "éire"].includes(v)) return "IE";
  return "OTHER";
}

export function validatePostalCode(postal: string, country: CountryCode): string | null {
  const v = postal.trim();
  if (!v) return null;
  if (country === "FR") {
    if (!/^\d{5}$/.test(v)) return "French postal codes are 5 digits (e.g., 75001).";
    return null;
  }
  if (country === "IE") {
    // Eircode: routing key (3) + unique identifier (4), space optional.
    // e.g. D02 X285, A92 P3FY, V94 K7HF. Lenient on the routing-key allowlist
    // so new keys don't get rejected; strict on shape.
    if (!/^[A-Za-z0-9]{3}\s?[A-Za-z0-9]{4}$/.test(v))
      return "Irish Eircodes look like D02 X285 (3 characters, space, 4 characters).";
    const alnum = v.replace(/\s/g, "");
    if (!/[0-9]/.test(alnum) || !/[A-Za-z]/.test(alnum))
      return "Irish Eircodes look like D02 X285 (3 characters, space, 4 characters).";
    return null;
  }
  if (v.length < 3 || v.length > 12 || !/^[A-Za-z0-9][A-Za-z0-9 .\-]*$/.test(v))
    return "Enter a valid postal code (3–12 characters).";
  return null;
}

export interface AddressInput {
  addressLine1?: unknown;
  city?: unknown;
  postalCode?: unknown;
  country?: unknown;
}

const asText = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Field-level errors; empty object = valid. Only validates provided values
 * (shipping info stays optional) — format is enforced when a value is present. */
export function validateAddress(input: AddressInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const street = asText(input.addressLine1);
  const city = asText(input.city);
  const postal = asText(input.postalCode);
  const country = asText(input.country);
  const code = normalizeCountry(country);

  if (street && street.length < 3)
    errors.addressLine1 = "Enter a street with number and name (e.g., 10 Rue de la Paix).";
  if (city && city.length < 2) errors.city = "Enter a city.";
  if (country && country.length < 2) errors.country = "Choose a country.";
  if (postal) {
    const msg = validatePostalCode(postal, code);
    if (msg) errors.postalCode = msg;
  }
  return errors;
}
