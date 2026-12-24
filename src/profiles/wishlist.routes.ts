import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { getEvent, requireMember } from "../events/authz.js";
import { getSqlite, requireUserId } from "../db/access.js";
import { isWishlistLocked } from "../gift-receipts/access.js";
import { toItemJson, wishlistPatchSchema, wishlistPostSchema } from "./profile-helpers.js";
import type { WishlistRow } from "./profile-helpers.js";

export function registerWishlistRoutes(app: FastifyInstance): void {
  // ── Wishlist: list own ──
  app.get("/api/v1/events/:id/wishlist", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const rows = sqlite
      .prepare(
        `SELECT * FROM wishlist_items WHERE event_id = ? AND user_id = ? ORDER BY position, created_at`,
      )
      .all(id, userId) as unknown as WishlistRow[];
    return rows.map(toItemJson);
  });

  // ── Wishlist: add own ──
  app.post(
    "/api/v1/events/:id/wishlist",
    { schema: { body: wishlistPostSchema } },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const userId = requireUserId(req);
      const { id } = req.params as { id: string };
      const ev = getEvent(sqlite, id);
      if (!ev) return reply.code(404).send({ error: "not_found" });
      const check = requireMember(sqlite, id, userId);
      if (!check.ok) return reply.code(check.status).send({ error: check.error });
      if (isWishlistLocked(sqlite, id, userId)) {
        return reply.code(409).send({ error: "wishlist_locked" });
      }
      const b = req.body as { label: string; url?: string; position?: number };
      const now = Date.now();
      const itemId = randomUUID();
      let position: number;
      if (typeof b.position === "number") {
        position = Math.max(0, b.position);
        sqlite
          .prepare(
            `UPDATE wishlist_items SET position = position + 1 WHERE event_id = ? AND user_id = ? AND position >= ?`,
          )
          .run(id, userId, position);
      } else {
        const mx = sqlite
          .prepare(
            `SELECT COALESCE(MAX(position), -1) AS mx FROM wishlist_items WHERE event_id = ? AND user_id = ?`,
          )
          .get(id, userId) as { mx: number } | undefined;
        position = (mx?.mx ?? -1) + 1;
      }
      sqlite
        .prepare(
          `INSERT INTO wishlist_items (id, event_id, user_id, label, url, price_hint, priority, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
        )
        .run(itemId, id, userId, b.label, b.url ?? null, position, now, now);
      const row = sqlite.prepare(`SELECT * FROM wishlist_items WHERE id = ?`).get(itemId) as
        WishlistRow | undefined;
      if (!row) return reply.code(404).send({ error: "not_found" });
      return reply.code(201).send(toItemJson(row));
    },
  );

  // ── Wishlist: update own ──
  app.patch(
    "/api/v1/events/:id/wishlist/:itemId",
    { schema: { body: wishlistPatchSchema } },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const userId = requireUserId(req);
      const { id, itemId } = req.params as { id: string; itemId: string };
      const ev = getEvent(sqlite, id);
      if (!ev) return reply.code(404).send({ error: "not_found" });
      const check = requireMember(sqlite, id, userId);
      if (!check.ok) return reply.code(check.status).send({ error: check.error });
      const row = sqlite
        .prepare(`SELECT * FROM wishlist_items WHERE id = ? AND event_id = ?`)
        .get(itemId, id) as (WishlistRow & { user_id: string; position: number }) | undefined;
      if (!row) return reply.code(404).send({ error: "not_found" });
      if (row.user_id !== userId) return reply.code(403).send({ error: "forbidden" });
      if (isWishlistLocked(sqlite, id, userId)) {
        return reply.code(409).send({ error: "wishlist_locked" });
      }
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b.position === "number" && b.position !== row.position) {
        const items = sqlite
          .prepare(
            `SELECT id FROM wishlist_items WHERE event_id = ? AND user_id = ? AND id != ? ORDER BY position, created_at`,
          )
          .all(id, userId, itemId) as unknown as { id: string }[];
        const ids = items.map((r) => r.id);
        const target = Math.min(Math.max(0, b.position), ids.length);
        ids.splice(target, 0, itemId);
        const upd = sqlite.prepare(
          `UPDATE wishlist_items SET position = ?, updated_at = ? WHERE id = ?`,
        );
        ids.forEach((wid: string, idx: number) => upd.run(idx, Date.now(), wid));
      }
      const sets: string[] = [];
      const vals: unknown[] = [];
      const map: Record<string, string> = {
        label: "label",
        url: "url",
      };
      for (const [json, col] of Object.entries(map)) {
        if (b[json] !== undefined) {
          sets.push(`${col} = ?`);
          vals.push(b[json]);
        }
      }
      sets.push(`updated_at = ?`);
      vals.push(Date.now());
      sqlite
        .prepare(`UPDATE wishlist_items SET ${sets.join(", ")} WHERE id = ?`)
        .run(...vals, itemId);
      const updated = sqlite.prepare(`SELECT * FROM wishlist_items WHERE id = ?`).get(itemId) as
        WishlistRow | undefined;
      if (!updated) return reply.code(404).send({ error: "not_found" });
      return toItemJson(updated);
    },
  );

  // ── Wishlist: delete own ──
  app.delete("/api/v1/events/:id/wishlist/:itemId", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id, itemId } = req.params as { id: string; itemId: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const row = sqlite
      .prepare(`SELECT * FROM wishlist_items WHERE id = ? AND event_id = ?`)
      .get(itemId, id) as { user_id: string } | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    if (row.user_id !== userId) return reply.code(403).send({ error: "forbidden" });
    if (isWishlistLocked(sqlite, id, userId)) {
      return reply.code(409).send({ error: "wishlist_locked" });
    }
    sqlite.prepare(`DELETE FROM wishlist_items WHERE id = ?`).run(itemId);
    // Compact sibling positions.
    const sibs = sqlite
      .prepare(
        `SELECT id FROM wishlist_items WHERE event_id = ? AND user_id = ? ORDER BY position, created_at`,
      )
      .all(id, userId) as unknown as { id: string }[];
    const upd = sqlite.prepare(`UPDATE wishlist_items SET position = ? WHERE id = ?`);
    sibs.forEach((s, idx: number) => upd.run(idx, s.id));
    return { eventId: id, itemId, removed: true };
  });
}
