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
    }));
  });
}
