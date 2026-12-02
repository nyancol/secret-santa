import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { getSqlite, requireUserId } from "../db/access.js";
import { HttpError } from "../http/errors.js";
import { rateLimitPresets } from "../security.js";
import { getAdsUser, knightRequired, marketerRequired } from "./guards.js";
import { getBrickHolders, transferBrick } from "../bricks/client.js";
import { resolveBriqueUserId } from "../bricks/resolve.js";
import type { AppConfig } from "../config.js";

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
  // ── Marketer status (reconciled with Brique ground truth) ──
  app.get("/api/v1/marketer/me", async (req) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    let u = getAdsUser(sqlite, userId);
    if (!u) throw new HttpError(401, "unauthorized");
    // Brique is the source of truth for who holds blue. A knight holding
    // blue outside Santa (seized / handed over in the Brique app) must read
    // as marketer without having to "take" a brick they already own.
    if (u.isKnight && !u.isMarketer && config.brickEnabled) {
      try {
        const briqueUserId = await resolveBriqueUserId(config, sqlite, u.id);
        if (briqueUserId != null) {
          const holders = await getBrickHolders(config);
          if (holders.blue?.holderId === briqueUserId) {
            const now = Date.now();
            sqlite.transaction(() => {
              sqlite.prepare(`UPDATE users SET is_marketer = 0 WHERE is_marketer = 1`).run();
              sqlite
                .prepare(
                  `UPDATE users SET is_marketer = 1, brick_hold = 'blue', brick_sync = 'ok',
                   brique_user_id = COALESCE(?, brique_user_id), updated_at = ? WHERE id = ?`,
                )
                .run(briqueUserId, now, u!.id);
            })();
            u = getAdsUser(sqlite, userId) ?? u;
          }
        }
      } catch {
        // Brique unreachable: keep local state, served as unverified below.
      }
    }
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
