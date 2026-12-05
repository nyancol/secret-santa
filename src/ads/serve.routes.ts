import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { createHash, randomUUID } from "node:crypto";
import { getSqlite, requireUserId } from "../db/access.js";
import { rateLimitPresets } from "../security.js";
import type { AppConfig } from "../config.js";

function dayOf(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function viewerHash(secret: string, userId: string, day: string): string {
  return createHash("sha256").update(`${userId}:${day}:${secret}`).digest("hex");
}

function lastCheck(sqlite: ReturnType<typeof getSqlite>): boolean {
  const row = sqlite
    .prepare(`SELECT match FROM marketer_checks ORDER BY checked_at DESC LIMIT 1`)
    .get() as { match: number } | undefined;
  return row ? Boolean(row.match) : true;
}

export function registerServeRoutes(app: FastifyInstance, config: AppConfig): void {
  // ── Serve the single active banner ──
  app.get("/api/v1/ads/serve", { config: rateLimitPresets.ads }, async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    void userId;
    const q = (req.query ?? {}) as { placement?: string };
    if (q.placement !== "top-header") {
      return reply.code(422).send({ error: "validation_error" });
    }
    if (!config.adsEnabled) return reply.code(204).send();
    const camp = sqlite.prepare(`SELECT * FROM campaigns WHERE status = 'active' LIMIT 1`).get() as
      Record<string, unknown> | undefined;
    if (!camp) return reply.code(204).send();
    const slot = sqlite
      .prepare(`SELECT * FROM campaign_slots WHERE campaign_id = ? AND placement = 'top-header'`)
      .get(camp.id as string) as Record<string, unknown> | undefined;
    if (!slot) return reply.code(204).send();
    const item = sqlite
      .prepare(`SELECT * FROM ad_library WHERE id = ?`)
      .get(slot.library_id as string) as Record<string, unknown> | undefined;
    if (!item) return reply.code(204).send();
    const owner = sqlite
      .prepare(`SELECT display_name FROM users WHERE id = ?`)
      .get(camp.owner_id as string) as { display_name: string | null } | undefined;
    const link = (item.link_url as string | null) ?? null;
    return {
      shape: "banner",
      id: item.id,
      libraryItemId: item.id,
      campaignId: camp.id,
      media: {
        url: item.media_url,
        mime: item.media_mime ?? null,
        w: item.media_w ?? null,
        h: item.media_h ?? null,
        alt: item.media_alt,
        animated: item.media_mime === "image/gif",
      },
      link: link ? { url: link } : null,
      placement: "top-header",
      clickable: link !== null,
      marketer: owner?.display_name ?? null,
      briqueVerified: lastCheck(sqlite),
      viewToken: randomUUID(),
    };
  });

  const track = async (
    req: FastifyRequest,
    reply: FastifyReply,
    kind: "impression" | "click" | "dismiss",
  ) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { viewToken?: string; placement?: string };
    if (typeof body.viewToken !== "string" || body.viewToken.length < 8) {
      return reply.code(422).send({ error: "validation_error" });
    }
    if (body.placement !== undefined && body.placement !== "top-header") {
      return reply.code(422).send({ error: "validation_error" });
    }
    const item = sqlite.prepare(`SELECT * FROM ad_library WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!item) return reply.code(404).send({ error: "not_found" });
    if (kind === "click" && !item.link_url) {
      return reply.code(422).send({ error: "not_clickable" });
    }
    const camp = sqlite
      .prepare(`SELECT campaign_id FROM campaign_slots WHERE library_id = ? LIMIT 1`)
      .get(id) as { campaign_id: string } | undefined;
    const now = Date.now();
    const day = dayOf(now);
    try {
      sqlite
        .prepare(
          `INSERT INTO ad_events (campaign_id, library_id, placement, kind, viewer_hash, view_token, day, created_at)
           VALUES (?, ?, 'top-header', ?, ?, ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        )
        .run(
          (camp?.campaign_id as string | undefined) ?? null,
          id,
          kind,
          viewerHash(config.sessionSecret, userId, day),
          body.viewToken,
          day,
          now,
        );
    } catch (err) {
      // ON CONFLICT DO NOTHING already absorbs duplicate view_tokens; a throw
      // here is a real DB failure, not a client error — don't mask it as 422.
      req.log.error({ err }, "ads.track insert failed");
      return reply.code(500).send({ error: "internal_error" });
    }
    return { ok: true };
  };

  app.post("/api/v1/ads/:id/impression", { config: rateLimitPresets.ads }, async (req, reply) =>
    track(req, reply, "impression"),
  );
  app.post("/api/v1/ads/:id/click", { config: rateLimitPresets.ads }, async (req, reply) =>
    track(req, reply, "click"),
  );
  app.post("/api/v1/ads/:id/dismiss", { config: rateLimitPresets.ads }, async (req, reply) =>
    track(req, reply, "dismiss"),
  );

  // ── Stats: day table since first serve, zero-filled ──
  app.get("/api/v1/campaigns/:id/stats", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const q = (req.query ?? {}) as { days?: string };
    const camp = sqlite.prepare(`SELECT * FROM campaigns WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!camp) return reply.code(404).send({ error: "not_found" });
    const me = sqlite.prepare(`SELECT is_knight FROM users WHERE id = ?`).get(userId) as
      { is_knight: number | null } | undefined;
    if (camp.owner_id !== userId && !me?.is_knight) {
      return reply.code(403).send({ error: "forbidden" });
    }
    const days = Math.min(Math.max(Number(q.days ?? 30) || 30, 1), 365);
    const first = sqlite
      .prepare(
        `SELECT day FROM ad_events WHERE campaign_id = ? AND kind IN ('impression','click') ORDER BY day ASC LIMIT 1`,
      )
      .get(id) as { day: string } | undefined;
    const startDay = first?.day ?? dayOf(Date.now());
    const today = dayOf(Date.now());
    const rows = sqlite
      .prepare(
        `SELECT day, kind, placement, COUNT(*) AS n FROM ad_events
         WHERE campaign_id = ? AND kind IN ('impression','click','dismiss') AND day >= ? AND day <= ?
         GROUP BY day, kind, placement`,
      )
      .all(id, startDay, today) as Array<{
      day: string;
      kind: string;
      placement: string | null;
      n: number;
    }>;
    const bannerKey = (day: string, kind: string) =>
      rows
        .filter(
          (r) => r.day === day && r.kind === kind && (r.placement ?? "top-header") === "top-header",
        )
        .reduce((acc, r) => acc + r.n, 0);
    const sponsoredKey = (day: string) =>
      rows
        .filter((r) => r.day === day && r.kind === "click" && r.placement === "wishlist-row")
        .reduce((acc, r) => acc + r.n, 0);
    const byDay: Array<{
      day: string;
      views: number;
      clicks: number;
      dismissals: number;
      adds: number;
    }> = [];
    const d = new Date(`${startDay}T00:00:00Z`);
    const end = new Date(`${today}T00:00:00Z`);
    while (d <= end && byDay.length < days) {
      const key = d.toISOString().slice(0, 10);
      byDay.push({
        day: key,
        views: bannerKey(key, "impression"),
        clicks: bannerKey(key, "click"),
        dismissals: bannerKey(key, "dismiss"),
        adds: sponsoredKey(key),
      });
      d.setUTCDate(d.getUTCDate() + 1);
    }
    const totals = byDay.reduce(
      (acc, r) => ({
        impressions: acc.impressions + r.views,
        clicks: acc.clicks + r.clicks,
        dismissals: acc.dismissals + r.dismissals,
        adds: acc.adds + r.adds,
      }),
      { impressions: 0, clicks: 0, dismissals: 0, adds: 0 },
    );
    return {
      campaignId: id,
      totals: {
        impressions: totals.impressions,
        clicks: totals.clicks,
        dismissals: totals.dismissals,
      },
      ctr: totals.impressions > 0 ? totals.clicks / totals.impressions : 0,
      byDay: byDay.map(({ day, views, clicks, dismissals }) => ({
        day,
        views,
        clicks,
        dismissals,
      })),
      sponsored: {
        totals: { adds: totals.adds },
        byDay: byDay.map(({ day, adds }) => ({ day, adds })),
      },
    };
  });
}
