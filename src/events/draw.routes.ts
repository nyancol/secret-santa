import { randomInt } from "node:crypto";
import type Database from "better-sqlite3";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { DrawImpossibleError, solveDraw } from "./draw.js";
import { getEvent, requireMember, requireOrganiser } from "./authz.js";
import { listExclusions } from "./exclusions.routes.js";
import { withSpan } from "../observability/trace.js";
import { getSqlite, requireUserId } from "../db/access.js";
import { sendPublishNotifications } from "../email/mailer.js";
import type { AppConfig } from "../config.js";

/** Pure draw runner (testable without HTTP): assigns + persists in a txn. */
export async function doPublish(sqlite: Database.Database, id: string) {
  const participantRows = sqlite
    .prepare(`SELECT user_id FROM event_participants WHERE event_id = ?`)
    .all(id) as { user_id: string }[];
  const ids = participantRows.map((r) => r.user_id);
  if (ids.length < 2)
    return {
      error: {
        error: "draw_impossible",
        participantCount: ids.length,
        exclusions: listExclusions(sqlite, id),
      },
      status: 422 as const,
    };
  const exclRows = sqlite
    .prepare(`SELECT giver_id, recipient_id FROM event_exclusions WHERE event_id = ?`)
    .all(id) as { giver_id: string; recipient_id: string }[];
  const excluded = new Set(exclRows.map((r) => `${r.giver_id}>${r.recipient_id}`));

  let assignment: Map<string, string>;
  try {
    assignment = await withSpan(
      "santa.draw",
      { "event.id": id, "event.participant_count": ids.length },
      async () => solveDraw(ids, excluded, () => randomInt(1 << 30) / (1 << 30)),
    );
  } catch (err) {
    if (err instanceof DrawImpossibleError) {
      return {
        error: {
          error: "draw_impossible",
          participantCount: ids.length,
          exclusions: listExclusions(sqlite, id),
        },
        status: 422 as const,
      };
    }
    throw err;
  }

  const now = Date.now();
  const txn = sqlite.transaction(() => {
    const upd = sqlite
      .prepare(
        `UPDATE events SET status = 'drawn', updated_at = ? WHERE id = ? AND status = 'draft'`,
      )
      .run(now, id);
    if (upd.changes === 0) throw new Error("already_drawn");
    const ins = sqlite.prepare(
      `INSERT INTO event_assignments (event_id, giver_id, recipient_id, created_at) VALUES (?, ?, ?, ?)`,
    );
    for (const [giver, recipient] of assignment) ins.run(id, giver, recipient, now);
  });
  try {
    txn();
  } catch (err) {
    // The status-guarded UPDATE above makes a lost publish race land here as
    // `changes === 0`. Anything else (e.g. a real DB failure on a still-draft
    // event) must not masquerade as 409 — rethrow so it becomes a 500.
    const ev = sqlite.prepare(`SELECT status FROM events WHERE id = ?`).get(id) as
      { status: string } | undefined;
    if (!ev || ev.status !== "draft")
      return { error: { error: "already_drawn" }, status: 409 as const };
    throw err;
  }
  return {
    error: null,
    status: 200 as const,
    body: { eventId: id, status: "drawn", participantCount: ids.length },
  };
}

async function publishHandler(
  req: FastifyRequest,
  reply: FastifyReply,
  app: FastifyInstance,
  config: AppConfig,
) {
  const sqlite = getSqlite(app);
  const userId = requireUserId(req);
  const { id } = req.params as { id: string };
  const org = requireOrganiser(sqlite, id, userId);
  if (!org.ok) return reply.code(org.status).send({ error: org.error });
  const ev = getEvent(sqlite, id);
  if (!ev) return reply.code(404).send({ error: "not_found" });
  if (ev.status !== "draft") return reply.code(409).send({ error: "already_drawn" });
  const res = await doPublish(sqlite, id);
  if (res.error) return reply.code(res.status).send(res.error);
  // Email notifications: fire-and-log. A mail failure must never roll back
  // or fail the draw — per-recipient outcomes are recorded in
  // event_notifications and summarised on the response.
  let notifications = { attempted: 0, sent: 0, skipped: 0, failed: 0 };
  try {
    notifications = await withSpan("santa.notify_publish", { "event.id": id }, async () =>
      sendPublishNotifications(sqlite, app.mailer, id, {
        appOrigin: config.appOrigin,
        log: req.log,
      }),
    );
  } catch (err) {
    req.log.error({ err, eventId: id }, "email.publish_notify failed");
  }
  return { ...res.body, notifications };
}

export function registerDrawRoutes(app: FastifyInstance, deps?: { config: AppConfig }): void {
  const config = deps?.config ?? ({ appOrigin: "http://localhost:3000" } as AppConfig);
  // ── Publish & draw (organiser, draft -> drawn). Legacy POST .../draw kept as alias. ──
  const handler = (req: FastifyRequest, reply: FastifyReply) =>
    publishHandler(req, reply, app, config);
  app.post("/api/v1/events/:id/publish", handler);
  app.post("/api/v1/events/:id/draw", handler);

  // ── My giftee ──
  app.get("/api/v1/events/:id/my-giftee", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    // Organiser auto-joins, so requireMember covers both roles (incl. off-roster organiser).
    if (!requireMember(sqlite, id, userId).ok) {
      return reply.code(403).send({ error: "forbidden" });
    }
    if (ev.status !== "drawn") return reply.code(404).send({ error: "not_drawn" });
    const row = sqlite
      .prepare(
        `SELECT a.recipient_id AS gifteeId, u.display_name AS displayName, u.avatar_url AS avatarUrl
         FROM event_assignments a LEFT JOIN users u ON u.id = a.recipient_id
         WHERE a.event_id = ? AND a.giver_id = ?`,
      )
      .get(id, userId) as
      | {
          gifteeId: string;
          displayName: string | null;
          avatarUrl: string | null;
        }
      | undefined;
    if (!row) return reply.code(404).send({ error: "not_drawn" });
    return {
      eventId: id,
      giftee: {
        id: row.gifteeId,
        displayName: row.displayName ?? null,
        avatarUrl: row.avatarUrl ?? null,
      },
    };
  });
}
