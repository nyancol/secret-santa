import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { getEvent, requireMember, requireOrganiser } from "./authz.js";
import type { EventRecord } from "./authz.js";
import { eventBodySchema, eventPatchSchema, toEventJson } from "./event-helpers.js";
import { getSqlite, requireUserId } from "../db/access.js";
import type { AppConfig } from "../config.js";
import { collectEventReceiptFiles } from "../gift-receipts/routes.js";
import { unlinkReceiptFiles } from "../gift-receipts/media.js";

export function registerEventCrudRoutes(app: FastifyInstance, deps?: { config: AppConfig }): void {
  // ── Create event ──
  app.post("/api/v1/events", { schema: { body: eventBodySchema } }, async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const b = req.body as { name: string; description?: string; budgetAmount: number };
    const id = randomUUID();
    const now = Date.now();
    // Currency is hardcoded to euro: every event is stored as EUR.
    const currency = "EUR";
    sqlite
      .prepare(
        `INSERT INTO events (id, name, description, signup_deadline, draw_date, gift_date, budget_amount, budget_currency, organiser_id, status, created_at, updated_at)
         VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, ?, 'draft', ?, ?)`,
      )
      .run(id, b.name, b.description ?? null, b.budgetAmount, currency, userId, now, now);
    // Organiser auto-joins.
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO event_participants (event_id, user_id, created_at) VALUES (?, ?, ?)`,
      )
      .run(id, userId, now);
    const row = getEvent(sqlite, id);
    if (!row) return reply.code(500).send({ error: "internal_error" });
    return reply.code(201).send(toEventJson(row));
  });

  // ── List my events: organiser sees drafts + drawn; members see drawn only ──
  app.get("/api/v1/events", async (req) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const rows = sqlite
      .prepare(
        `SELECT e.*, CASE WHEN e.organiser_id = ? THEN 'organiser' ELSE 'member' END AS role
         FROM events e WHERE e.organiser_id = ?
            OR EXISTS (SELECT 1 FROM event_participants p WHERE p.event_id = e.id AND p.user_id = ? AND e.status = 'drawn')
         ORDER BY e.created_at DESC`,
      )
      .all(userId, userId, userId) as (EventRecord & { role: string })[];
    return rows.map((r) => ({ ...toEventJson(r), role: r.role }));
  });

  // ── Event details (+ roster) ──
  app.get("/api/v1/events/:id", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const row = getEvent(sqlite, id);
    if (!row) return reply.code(404).send({ error: "not_found" });
    const roster = sqlite
      .prepare(
        `SELECT p.user_id AS id, u.display_name AS displayName, u.avatar_url AS avatarUrl FROM event_participants p
         LEFT JOIN users u ON u.id = p.user_id WHERE p.event_id = ? ORDER BY p.created_at`,
      )
      .all(id);
    return { ...toEventJson(row), roster };
  });

  // ── Update event (organiser, draft + drawn for title/details) ──
  app.patch("/api/v1/events/:id", { schema: { body: eventPatchSchema } }, async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const org = requireOrganiser(sqlite, id, userId);
    if (!org.ok) return reply.code(org.status).send({ error: org.error });
    const b = req.body as Record<string, unknown>;
    const map: Record<string, string> = {
      name: "name",
      description: "description",
      budgetAmount: "budget_amount",
      // No budgetCurrency: currency is hardcoded to EUR and never changes.
    };
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [json, col] of Object.entries(map)) {
      if (b[json] !== undefined) {
        if (typeof b[json] === "string" && b[json].trim() === "") continue; // blank = keep existing
        sets.push(`${col} = ?`);
        vals.push(b[json]);
      }
    }
    if (sets.length > 0) {
      sets.push(`updated_at = ?`);
      vals.push(Date.now());
      sqlite.prepare(`UPDATE events SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    }
    const updated = getEvent(sqlite, id);
    if (!updated) return reply.code(404).send({ error: "not_found" });
    return toEventJson(updated);
  });

  // ── Delete event (organiser only, draft or drawn) ──
  app.delete("/api/v1/events/:id", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const org = requireOrganiser(sqlite, id, userId);
    if (!org.ok) return reply.code(org.status).send({ error: org.error });
    // Child rows (participants, exclusions, assignments, profiles, wishlist,
    // gift receipts/photos) cascade via ON DELETE CASCADE (foreign_keys pragma is ON).
    // Collect receipt media filenames first so they can be unlinked after the delete.
    const receiptFiles = collectEventReceiptFiles(sqlite, id);
    sqlite.prepare(`DELETE FROM events WHERE id = ?`).run(id);
    const giftMediaDir = deps?.config?.giftMediaDir;
    if (giftMediaDir && receiptFiles.length > 0) {
      await unlinkReceiptFiles(giftMediaDir, receiptFiles);
    }
    return { eventId: id, removed: true };
  });
}
