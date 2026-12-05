/** Banner library validation (v1). Future formats/slots extend the unions. */

export const BANNER_FORMAT = "banner-1200x120" as const;

export const ALLOWED_BANNER_MIMES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

export const MAX_ALT_LENGTH = 125;

export function isHttpsUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateAlt(alt: string | null | undefined): string | null {
  const v = (alt ?? "").trim();
  if (v.length < 1 || v.length > MAX_ALT_LENGTH) return "alt must be 1..125 characters";
  return null;
}

export function validateFormat(format: string | null | undefined): string | null {
  if (format !== BANNER_FORMAT) return `format must be ${BANNER_FORMAT} in v1`;
  return null;
}
