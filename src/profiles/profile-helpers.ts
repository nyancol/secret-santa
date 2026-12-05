export interface ProfileRow {
  recipient_name: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  postal_code: string | null;
  country: string | null;
  phone: string | null;
  notes: string | null;
}

export interface WishlistRow {
  id: string;
  label: string;
  url: string | null;
  position: number;
  user_id?: string;
  sponsored_id?: string | null;
}

export const profileBodySchema = {
  type: "object",
  properties: {
    recipientName: { type: "string", maxLength: 200 },
    addressLine1: { type: "string", maxLength: 300 },
    addressLine2: { type: "string", maxLength: 300 },
    city: { type: "string", maxLength: 150 },
    postalCode: { type: "string", maxLength: 30 },
    country: { type: "string", maxLength: 100 },
    phone: { type: "string", maxLength: 50 },
    notes: { type: "string", maxLength: 2000 },
  },
};

export const wishlistPostSchema = {
  type: "object",
  required: ["label"],
  properties: {
    label: { type: "string", minLength: 1, maxLength: 300 },
    url: { type: "string", maxLength: 2000 },
    position: { type: "integer", minimum: 0 },
  },
};

export const wishlistPatchSchema = {
  type: "object",
  properties: {
    label: { type: "string", minLength: 1, maxLength: 300 },
    url: { type: "string", maxLength: 2000 },
    position: { type: "integer", minimum: 0 },
  },
};

export function toProfileJson(row: ProfileRow | null) {
  if (!row) return null;
  return {
    recipientName: row.recipient_name ?? null,
    addressLine1: row.address_line1 ?? null,
    addressLine2: row.address_line2 ?? null,
    city: row.city ?? null,
    postalCode: row.postal_code ?? null,
    country: row.country ?? null,
    phone: row.phone ?? null,
    notes: row.notes ?? null,
  };
}

export function toItemJson(row: WishlistRow) {
  return {
    id: row.id,
    label: row.label,
    url: row.url ?? null,
    position: row.position,
    sponsoredId: row.sponsored_id ?? null,
  };
}
