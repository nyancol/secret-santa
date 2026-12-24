/** Shared gift-receipt guards (wishlist lock checks). */
import type { SantaDb } from "../events/authz.js";

/** True when the caller has a confirmed gift receipt for the event. */
export function isWishlistLocked(sqlite: SantaDb, eventId: string, userId: string): boolean {
  const row = sqlite
    .prepare(`SELECT 1 FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
    .get(eventId, userId) as unknown;
  return Boolean(row);
}
