import type { FastifyInstance } from "fastify";
import { getEvent, requireMember } from "../events/authz.js";
import { getSqlite, requireUserId } from "../db/access.js";
import { toItemJson, toProfileJson } from "./profile-helpers.js";
import type { ProfileRow, WishlistRow } from "./profile-helpers.js";

export function registerDirectoryRoutes(app: FastifyInstance): void {
  // ── Participant directory (profiles + wishlists, NEVER assignments) ──
  app.get("/api/v1/events/:id/participants", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    // Privacy by construction: query touches users + profiles + wishlist only.
    interface MemberRow extends ProfileRow {
      userId: string;
      displayName: string | null;
      avatarUrl: string | null;
    }
    const members = sqlite
      .prepare(
        `SELECT p.user_id AS userId, u.display_name AS displayName, u.avatar_url AS avatarUrl,
                pr.recipient_name, pr.address_line1, pr.address_line2, pr.city,
                pr.postal_code, pr.country, pr.phone, pr.notes
         FROM event_participants p LEFT JOIN users u ON u.id = p.user_id
         LEFT JOIN participant_profiles pr ON pr.event_id = p.event_id AND pr.user_id = p.user_id
         WHERE p.event_id = ? ORDER BY p.created_at`,
      )
      .all(id) as unknown as MemberRow[];
    const items = sqlite
      .prepare(
        `SELECT * FROM wishlist_items WHERE event_id = ? ORDER BY user_id, position, created_at`,
      )
      .all(id) as unknown as (WishlistRow & { user_id: string })[];
    const byUser = new Map<string, ReturnType<typeof toItemJson>[]>();
    for (const it of items) {
      const arr = byUser.get(it.user_id) ?? [];
      arr.push(toItemJson(it));
      byUser.set(it.user_id, arr);
    }
    const receiptRows = sqlite
      .prepare(
        `SELECT event_id, user_id, received_at, message, updated_at FROM gift_receipts WHERE event_id = ?`,
      )
      .all(id) as unknown as {
      event_id: string;
      user_id: string;
      received_at: number;
      message: string | null;
      updated_at: number;
    }[];
    const photoRows = sqlite
      .prepare(
        `SELECT id, event_id, user_id, filename, position, created_at FROM gift_receipt_photos
         WHERE event_id = ? ORDER BY user_id, position, created_at`,
      )
      .all(id) as unknown as {
      id: string;
      event_id: string;
      user_id: string;
      filename: string;
      position: number;
      created_at: number;
    }[];
    const photosByUser = new Map<string, { id: string; url: string }[]>();
    for (const p of photoRows) {
      const arr = photosByUser.get(p.user_id) ?? [];
      arr.push({
        id: p.id,
        url: `/api/v1/events/${encodeURIComponent(id)}/receipts/${encodeURIComponent(p.user_id)}/photos/${encodeURIComponent(p.id)}`,
      });
      photosByUser.set(p.user_id, arr);
    }
    const receiptByUser = new Map<
      string,
      { receivedAt: number; message: string | null; photos: { id: string; url: string }[] }
    >();
    for (const r of receiptRows) {
      receiptByUser.set(r.user_id, {
        receivedAt: r.received_at,
        message: r.message ?? null,
        photos: photosByUser.get(r.user_id) ?? [],
      });
    }
    return members.map((m) => ({
      userId: m.userId,
      displayName: m.displayName ?? null,
      avatarUrl: m.avatarUrl ?? null,
      profile: toProfileJson({
        recipient_name: m.recipient_name,
        address_line1: m.address_line1,
        address_line2: m.address_line2,
        city: m.city,
        postal_code: m.postal_code,
        country: m.country,
        phone: m.phone,
        notes: m.notes,
      }),
      wishlist: byUser.get(m.userId) ?? [],
      receipt: receiptByUser.get(m.userId) ?? null,
    }));
  });
}
