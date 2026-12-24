import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { getEvent, requireMember } from "../events/authz.js";
import { getSqlite, requireUserId } from "../db/access.js";
import { isHttpsUrl } from "./shapes.js";
import { marketerRequired } from "./guards.js";
import { isWishlistLocked } from "../gift-receipts/access.js";

function toPickJson(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    ownerId: row.owner_id,
    campaignId: row.campaign_id ?? null,
    label: row.label,
    url: row.url ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validatePick(body: Record<string, unknown>): string | null {
  const label = typeof body.label === "string" ? body.label.trim() : "";
  if (label.length < 1 || label.length > 300) return "bad_label";
  const urlRaw = body.url == null || body.url === "" ? null : String(body.url).trim();
  if (urlRaw !== null && !isHttpsUrl(urlRaw)) return "bad_url";
  return null;
}

function activeCampaignId(sqlite: ReturnType<typeof getSqlite>): string | null {
  const row = sqlite.prepare(`SELECT id FROM campaigns WHERE status = 'active' LIMIT 1`).get() as
    { id: string } | undefined;
  return row?.id ?? null;
}

function dayOf(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function registerSponsoredRoutes(app: FastifyInstance): void {
  // ── List live pick (any authed; empty when no active campaign) ──
  app.get("/api/v1/sponsored-items", async (req) => {
    const sqlite = getSqlite(app);
    requireUserId(req);
    const campId = activeCampaignId(sqlite);
    if (!campId) return { items: [] };
    const rows = sqlite
      .prepare(
        `SELECT * FROM sponsored_items WHERE campaign_id = ? ORDER BY created_at DESC LIMIT 1`,
      )
      .all(campId) as Record<string, unknown>[];
    return { items: rows.map(toPickJson) };
  });

  // ── Set/replace pick (marketer, active campaign required; single global) ──
  app.post("/api/v1/sponsored-items", async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const campId = activeCampaignId(sqlite);
    if (!campId) return reply.code(409).send({ error: "bad_state" });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const err = validatePick(body);
    if (err) return reply.code(422).send({ error: "validation_error", details: err });
    const label = String(body.label).trim();
    const url = body.url == null || body.url === "" ? null : String(body.url).trim();
    const id = randomUUID();
    const now = Date.now();
    sqlite.transaction(() => {
      sqlite.prepare(`DELETE FROM sponsored_items WHERE campaign_id = ?`).run(campId);
      sqlite
        .prepare(
          `INSERT INTO sponsored_items (id, owner_id, campaign_id, label, url, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, u.id, campId, label, url, now, now);
    })();
    const row = sqlite.prepare(`SELECT * FROM sponsored_items WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return reply.code(201).send(toPickJson(row));
  });

  // ── Update pick (owner-marketer) ──
  app.put("/api/v1/sponsored-items/:id", async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const { id } = req.params as { id: string };
    const row = sqlite.prepare(`SELECT * FROM sponsored_items WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    if (row.owner_id !== u.id) return reply.code(403).send({ error: "forbidden" });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (body.label !== undefined) {
      const label = String(body.label).trim();
      if (label.length < 1 || label.length > 300)
        return reply.code(422).send({ error: "validation_error", details: "bad_label" });
      sets.push("label = ?");
      vals.push(label);
    }
    if (body.url !== undefined) {
      const v = body.url == null || body.url === "" ? null : String(body.url).trim();
      if (v !== null && !isHttpsUrl(v))
        return reply.code(422).send({ error: "validation_error", details: "bad_url" });
      sets.push("url = ?");
      vals.push(v);
    }
    if (sets.length === 0) return toPickJson(row);
    sets.push("updated_at = ?");
    vals.push(Date.now());
    sqlite.prepare(`UPDATE sponsored_items SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    const updated = sqlite.prepare(`SELECT * FROM sponsored_items WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return toPickJson(updated);
  });

  // ── Remove pick (owner-marketer; copies keep values, provenance nulls) ──
  app.delete("/api/v1/sponsored-items/:id", async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const { id } = req.params as { id: string };
    const row = sqlite.prepare(`SELECT * FROM sponsored_items WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    if (row.owner_id !== u.id) return reply.code(403).send({ error: "forbidden" });
    sqlite.prepare(`UPDATE wishlist_items SET sponsored_id = NULL WHERE sponsored_id = ?`).run(id);
    sqlite.prepare(`DELETE FROM sponsored_items WHERE id = ?`).run(id);
    return { id, removed: true };
  });

  // ── One-click add: copy live pick into my event wishlist ──
  app.post("/api/v1/events/:id/wishlist/from-sponsored/:sponsoredId", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id, sponsoredId } = req.params as { id: string; sponsoredId: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    if (isWishlistLocked(sqlite, id, userId)) {
      return reply.code(409).send({ error: "wishlist_locked" });
    }
    const campId = activeCampaignId(sqlite);
    const sp = sqlite.prepare(`SELECT * FROM sponsored_items WHERE id = ?`).get(sponsoredId) as
      { id: string; label: string; url: string | null; campaign_id: string | null } | undefined;
    // Only the live pick (attached to the active campaign) can be added.
    if (!sp || !campId || sp.campaign_id !== campId)
      return reply.code(404).send({ error: "not_found" });
    const mx = sqlite
      .prepare(
        `SELECT COALESCE(MAX(position), -1) AS mx FROM wishlist_items WHERE event_id = ? AND user_id = ?`,
      )
      .get(id, userId) as { mx: number } | undefined;
    const position = (mx?.mx ?? -1) + 1;
    const itemId = randomUUID();
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO wishlist_items (id, event_id, user_id, label, url, price_hint, priority, position, sponsored_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`,
      )
      .run(itemId, id, userId, sp.label, sp.url, position, sp.id, now, now);
    const row = sqlite.prepare(`SELECT * FROM wishlist_items WHERE id = ?`).get(itemId) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    try {
      sqlite
        .prepare(
          `INSERT INTO ad_events (campaign_id, library_id, placement, kind, viewer_hash, view_token, day, created_at)
             VALUES (?, NULL, 'wishlist-row', 'click', NULL, ?, ?, ?)`,
        )
        .run(campId, `sponsored:${sp.id}:${itemId}`, dayOf(now), now);
    } catch {
      /* tracking is best-effort */
    }
    return reply.code(201).send({
      id: row.id,
      label: row.label,
      url: (row.url as string | null) ?? null,
      position: row.position,
      sponsoredId: (row.sponsored_id as string | null) ?? sp.id,
    });
  });
}
