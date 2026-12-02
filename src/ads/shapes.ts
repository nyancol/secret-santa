/** Banner library + slot assignment (v1). Future formats/slots extend the unions. */

export const TOP_HEADER_PLACEMENT = "top-header" as const;
export type PlacementId = typeof TOP_HEADER_PLACEMENT;
export const BANNER_FORMAT = "banner-1200x120" as const;
export type BannerFormat = typeof BANNER_FORMAT;
export const TOP_HEADER_SIZE = { w: 1200, h: 120 } as const;

export const ALLOWED_BANNER_MIMES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type AllowedBannerMime = (typeof ALLOWED_BANNER_MIMES)[number];

export const MAX_ALT_LENGTH = 125;

export interface AdMedia {
  kind: "image";
  url: string;
  mime: AllowedBannerMime | string;
  width: number | null;
  height: number | null;
  alt: string;
  animated: boolean;
}

export interface AdLink {
  url: string;
}

export interface LibraryItem {
  id: string;
  ownerId: string;
  format: BannerFormat;
  media: AdMedia;
  link: AdLink | null;
  createdAt: number;
}

export interface SlotAssignment {
  campaignId: string;
  placement: PlacementId;
  libraryItemId: string;
  updatedAt: number;
}

export interface BannerCreative {
  shape: "banner";
  id: string;
  libraryItemId: string;
  campaignId: string;
  media: AdMedia;
  link: AdLink | null;
  placement: PlacementId;
  clickable: boolean;
  marketer: string | null;
  briqueVerified: boolean;
  viewToken: string;
}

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
