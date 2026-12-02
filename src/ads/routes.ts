import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { getSqlite, requireUserId } from "../db/access.js";
import { HttpError } from "../http/errors.js";
import { rateLimitPresets } from "../security.js";
import { getAdsUser, knightRequired, marketerRequired } from "./guards.js";
import {
  getBrickHolders,
  getBrickTransfers,
  getBriqueUserBySub,
  transferBrick,
} from "../bricks/client.js";
import type { AppConfig } from "../config.js";

/**
 * Resolve a Santa user to their Brique user id WITHOUT requiring a Brique
 * login: the service user does the lookup. Order: stored id → exact OIDC
 * `sub` match (`GET /api/users/by-sub`) → displayName match on holders →
 * displayName match on transfer history. Cached on the user row on any hit.
 * Returns null when unresolvable (unknown name/sub or Brique unreachable).
 */
async function resolveBriqueUserId(
  config: AppConfig,
  sqlite: ReturnType<typeof getSqlite>,
  santaUserId: string,
): Promise<number | null> {
  const row = sqlite
    .prepare(`SELECT brique_user_id, display_name, sub FROM users WHERE id = ?`)
    .get(santaUserId) as
    { brique_user_id: number | null; display_name: string | null; sub: string | null } | undefined;
  if (row?.brique_user_id != null) return row.brique_user_id;
  if (!config.brickEnabled) return null;
  const store = (id: number) => {
    sqlite.prepare(`UPDATE users SET brique_user_id = ? WHERE id = ?`).run(id, santaUserId);
    return id;
  };
  // Exact match on the shared OIDC sub (same PocketID issuer both apps).
  // Missing endpoint (404) falls through to name matching.
  if (row?.sub) {
    try {
      const hit = await getBriqueUserBySub(config, row.sub);
      if (hit) return store(hit.id);
    } catch {
      return null;
    }
  }
  const displayName = row?.display_name?.trim();
  if (!displayName) return null;
  const needle = displayName.toLowerCase();
  try {
    const holders = await getBrickHolders(config);
    const candidates: Array<{ id: number; name: string }> = [];
    if (holders.blue) candidates.push({ id: holders.blue.holderId, name: holders.blue.holderName });
    if (holders.red) candidates.push({ id: holders.red.holderId, name: holders.red.holderName });
    const hit = candidates.find((n) => n.name.toLowerCase() === needle);
    if (hit) return store(hit.id);
  } catch {
    return null;
  }
  try {
    const transfers = await getBrickTransfers(config);
    for (const tr of transfers) {
      if (tr.toName?.toLowerCase() === needle) return store(tr.toId);
      if (tr.fromName?.toLowerCase() === needle && tr.fromId != null) return store(tr.fromId);
    }
  } catch {
    return null;
  }
  return null;
}

function toCampaignJson(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    status: row.status,
    brickHold: row.brick_hold ?? null,
    briqueTransferId: row.brique_transfer_id ?? null,
    rejectReason: row.reject_reason ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function registerAdsRoutes(app: FastifyInstance, config: AppConfig): void {
  // ── Marketer status ──
  app.get("/api/v1/marketer/me", async (req) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const u = getAdsUser(sqlite, userId);
    if (!u) throw new HttpError(401, "unauthorized");
    const last = sqlite
      .prepare(`SELECT match FROM marketer_checks ORDER BY checked_at DESC LIMIT 1`)
      .get() as { match: number } | undefined;
    return {
      isKnight: u.isKnight,
      isMarketer: u.isMarketer,
      brickHold: u.brickHold,
      brickSync: u.brickSync,
      briqueUserId: u.briqueUserId,
      briqueVerified: last ? Boolean(last.match) : true,
      limits: {
        maxUploadMb: config.adsMaxMediaMb,
        allowedMimes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
      },
    };
  });

  // ── Request marketer (= take blue) ──
  app.post(
    "/api/v1/marketer/request",
    { config: rateLimitPresets.feedback },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const u = knightRequired(sqlite, req);
      const body = (req.body ?? {}) as { brickAttest?: string };
      if (
        typeof body.brickAttest !== "string" ||
        !body.brickAttest.toLowerCase().includes("blue brick")
      ) {
        return reply.code(422).send({ error: "validation_error" });
      }
      const briqueUserId = await resolveBriqueUserId(config, sqlite, u.id);
      if (briqueUserId == null && config.brickEnabled) {
        // No Brique login needed: the service user does all brick I/O. But we
        // still need to know WHO to transfer blue to — unresolvable when the
        // name never appeared in holders/transfers (or Brique is down).
        return reply.code(422).send({ error: "brique_identity_unresolved" });
      }
      const now = Date.now();
      let transferId: string | null = null;
      let sync: string = "ok";
      if (config.brickEnabled && briqueUserId != null) {
        // Already holding blue (e.g. seized in the Brique app): no transfer
        // needed, just record the grant. Otherwise the transfer would target
        // the current holder.
        let alreadyHolding = false;
        try {
          const holders = await getBrickHolders(config);
          alreadyHolding = holders.blue?.holderId === briqueUserId;
        } catch (err) {
          req.log.warn({ err }, "brick holders check failed during marketer request");
        }
        if (!alreadyHolding) {
          try {
            const displayName =
              (
                sqlite.prepare(`SELECT display_name FROM users WHERE id = ?`).get(u.id) as {
                  display_name: string | null;
                }
              ).display_name ?? u.id;
            const res = await transferBrick(
              config,
              "blue",
              briqueUserId,
              `santa-ads marketer request by ${displayName}`,
            );
            transferId = String(res.transferId);
          } catch (err) {
            // Fail-open: grant locally, reconcile via watchdog.
            req.log.warn({ err }, "brick transfer failed during marketer request (pending_sync)");
            sync = "pending";
          }
        }
      } else {
        transferId = `local-${randomUUID()}`;
      }
      const txn = sqlite.transaction(() => {
        // Singleton: revoke from everyone else first (handoff auto-closes).
        sqlite.prepare(`UPDATE users SET is_marketer = 0 WHERE is_marketer = 1`).run();
        sqlite
          .prepare(`UPDATE campaigns SET status = 'closed', updated_at = ? WHERE status = 'active'`)
          .run(now);
        sqlite
          .prepare(
            `UPDATE users SET is_marketer = 1, brick_hold = 'blue', brick_sync = ?, brique_user_id = COALESCE(?, brique_user_id), brique_transfer_id = COALESCE(?, brique_transfer_id), updated_at = ? WHERE id = ?`,
          )
          .run(sync, briqueUserId, transferId, now, u.id);
        sqlite
          .prepare(
            `INSERT INTO ad_events (campaign_id, placement, kind, view_token, day, created_at)
             VALUES (NULL, 'top-header', 'brick_hold', ?, ?, ?)`,
          )
          .run(`marketer:${u.id}:${now}`, new Date(now).toISOString().slice(0, 10), now);
      });
      txn();
      return { isMarketer: true, brickSync: sync, briqueTransferId: transferId };
    },
  );

  // ── Create campaign (marketer only; strict singleton: closes previous) ──
  app.post("/api/v1/campaigns", async (req, reply) => {
    const sqlite = getSqlite(app);
    marketerRequired(sqlite, req);
    const body = (req.body ?? {}) as { name?: string };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 1 || name.length > 200) {
      return reply.code(422).send({ error: "validation_error" });
    }
    const userId = requireUserId(req);
    const id = randomUUID();
    const now = Date.now();
    const txn = sqlite.transaction(() => {
      // Strict singleton: a new campaign replaces (closes) any previous one.
      sqlite
        .prepare(`UPDATE campaigns SET status = 'closed', updated_at = ? WHERE status != 'closed'`)
        .run(now);
      sqlite
        .prepare(
          `INSERT INTO campaigns (id, owner_id, name, status, created_at, updated_at)
           VALUES (?, ?, ?, 'active', ?, ?)`,
        )
        .run(id, userId, name, now, now);
    });
    txn();
    const row = sqlite.prepare(`SELECT * FROM campaigns WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return reply.code(201).send(toCampaignJson(row));
  });

  // ── Active campaign (any authed viewer) ──
  app.get("/api/v1/campaigns/active", async (req) => {
    const sqlite = getSqlite(app);
    requireUserId(req);
    const row = sqlite.prepare(`SELECT * FROM campaigns WHERE status = 'active' LIMIT 1`).get() as
      Record<string, unknown> | undefined;
    if (!row) return { campaign: null };
    const slot = sqlite
      .prepare(`SELECT * FROM campaign_slots WHERE campaign_id = ? AND placement = 'top-header'`)
      .get(row.id as string) as Record<string, unknown> | undefined;
    return { campaign: toCampaignJson(row), slot: slot ?? null };
  });

  // ── Close (owner-marketer or any knight; banners disappear) ──
  app.post("/api/v1/campaigns/:id/close", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const u = getAdsUser(sqlite, userId);
    if (!u) return reply.code(401).send({ error: "unauthorized" });
    const { id } = req.params as { id: string };
    const row = sqlite.prepare(`SELECT * FROM campaigns WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    const isOwner = row.owner_id === userId;
    if (!isOwner && !u.isKnight) return reply.code(403).send({ error: "forbidden" });
    if (row.status === "closed") return toCampaignJson(row);
    sqlite
      .prepare(`UPDATE campaigns SET status = 'closed', updated_at = ? WHERE id = ?`)
      .run(Date.now(), id);
    const updated = sqlite.prepare(`SELECT * FROM campaigns WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return toCampaignJson(updated);
  });

  // ── Pending list (approvers) ──
  app.get("/api/v1/campaigns/pending", async (req) => {
    const sqlite = getSqlite(app);
    knightRequired(sqlite, req);
    const rows = sqlite
      .prepare(`SELECT * FROM campaigns WHERE status = 'pending_shame' ORDER BY updated_at DESC`)
      .all() as Record<string, unknown>[];
    return { campaigns: rows.map(toCampaignJson) };
  });
}
