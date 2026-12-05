import type Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { requireDraft, requireMember, requireOrganiser } from "./authz.js";
import { getSqlite, requireUserId } from "../db/access.js";

export interface ExclusionRow {
  giverId: string;
  giverDisplayName: string | null;
  recipientId: string;
  recipientDisplayName: string | null;
}

export function listExclusions(
  sqlite: Database.Database,
  eventId: string,
): (ExclusionRow & { mutual: boolean })[] {
  const rows = sqlite
    .prepare(
      `SELECT x.giver_id AS giverId, u1.display_name AS giverDisplayName,
              x.recipient_id AS recipientId, u2.display_name AS recipientDisplayName
       FROM event_exclusions x
       LEFT JOIN users u1 ON u1.id = x.giver_id
       LEFT JOIN users u2 ON u2.id = x.recipient_id
       WHERE x.event_id = ? ORDER BY x.created_at`,
    )
    .all(eventId) as ExclusionRow[];
  const pairSet = new Set(rows.map((r) => `${r.giverId}>${r.recipientId}`));
  return rows.map((r) => ({
    ...r,
    mutual: pairSet.has(`${r.recipientId}>${r.giverId}`),
  }));
}

const exclusionSchema = {
  type: "object",
  required: ["giverId", "recipientId"],
  properties: {
    giverId: { type: "string", minLength: 1 },
    recipientId: { type: "string", minLength: 1 },
    mutual: { type: "boolean" },
  },
};

function checkExclusionPair(
  sqlite: Database.Database,
  eventId: string,
  giverId: string,
  recipientId: string,
): boolean {
  if (giverId === recipientId) return false;
  const g = sqlite
    .prepare(`SELECT 1 FROM event_participants WHERE event_id = ? AND user_id = ?`)
    .get(eventId, giverId) as unknown;
  const r = sqlite
    .prepare(`SELECT 1 FROM event_participants WHERE event_id = ? AND user_id = ?`)
    .get(eventId, recipientId) as unknown;
  return !!(g && r);
}

/** Writes a (possibly mutual) exclusion pair atomically. */
function insertExclusionPair(
  sqlite: Database.Database,
  eventId: string,
  giverId: string,
  recipientId: string,
  mutual: boolean,
  now: number,
): { giverId: string; recipientId: string }[] {
  const ins = sqlite.prepare(
    `INSERT OR IGNORE INTO event_exclusions (event_id, giver_id, recipient_id, created_at) VALUES (?, ?, ?, ?)`,
  );
  sqlite.transaction(() => {
    ins.run(eventId, giverId, recipientId, now);
    if (mutual) ins.run(eventId, recipientId, giverId, now);
  })();
  const stored = [{ giverId, recipientId }];
  if (mutual) stored.push({ giverId: recipientId, recipientId: giverId });
  return stored;
}

/** Deletes a (possibly mutual) exclusion pair atomically. Returns rows removed. */
function deleteExclusionPair(
  sqlite: Database.Database,
  eventId: string,
  giverId: string,
  recipientId: string,
  mutual: boolean,
): number {
  const del = sqlite.prepare(
    `DELETE FROM event_exclusions WHERE event_id = ? AND giver_id = ? AND recipient_id = ?`,
  );
  return sqlite.transaction(() => {
    let removed = (del.run(eventId, giverId, recipientId).changes as number) ?? 0;
    if (mutual) removed += (del.run(eventId, recipientId, giverId).changes as number) ?? 0;
    return removed;
  })();
}

export function registerExclusionRoutes(app: FastifyInstance): void {
  app.get("/api/v1/events/:id/exclusions", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    return { eventId: id, exclusions: listExclusions(sqlite, id) };
  });

  app.post(
    "/api/v1/events/:id/exclusions",
    { schema: { body: exclusionSchema } },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const userId = requireUserId(req);
      const { id } = req.params as { id: string };
      const org = requireOrganiser(sqlite, id, userId);
      if (!org.ok) return reply.code(org.status).send({ error: org.error });
      const draft = requireDraft(sqlite, id);
      if (!draft.ok) return reply.code(draft.status).send({ error: draft.error });
      const {
        giverId,
        recipientId,
        mutual = true,
      } = req.body as {
        giverId: string;
        recipientId: string;
        mutual?: boolean;
      };
      if (!checkExclusionPair(sqlite, id, giverId, recipientId)) {
        return reply.code(422).send({ error: "validation_error" });
      }
      const now = Date.now();
      const stored = insertExclusionPair(sqlite, id, giverId, recipientId, mutual, now);
      return reply.code(201).send({ eventId: id, exclusions: stored });
    },
  );

  app.delete(
    "/api/v1/events/:id/exclusions",
    { schema: { body: exclusionSchema } },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const userId = requireUserId(req);
      const { id } = req.params as { id: string };
      const org = requireOrganiser(sqlite, id, userId);
      if (!org.ok) return reply.code(org.status).send({ error: org.error });
      const draft = requireDraft(sqlite, id);
      if (!draft.ok) return reply.code(draft.status).send({ error: draft.error });
      const {
        giverId,
        recipientId,
        mutual = true,
      } = (req.body ?? {}) as {
        giverId?: string;
        recipientId?: string;
        mutual?: boolean;
      };
      if (!giverId || !recipientId) return reply.code(422).send({ error: "validation_error" });
      const removed = deleteExclusionPair(sqlite, id, giverId, recipientId, mutual);
      return { eventId: id, removed };
    },
  );
}
