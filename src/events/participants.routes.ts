import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { requireDraft, requireOrganiser } from "./authz.js";
import { getSqlite, requireUserId } from "../db/access.js";

export function registerParticipantRoutes(app: FastifyInstance): void {
  // ── Participants ──
  app.post(
    "/api/v1/events/:id/participants",
    {
      schema: {
        body: {
          type: "object",
          required: ["userId"],
          properties: { userId: { type: "string", minLength: 1 } },
        },
      },
    },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const userId = requireUserId(req);
      const { id } = req.params as { id: string };
      const org = requireOrganiser(sqlite, id, userId);
      if (!org.ok) return reply.code(org.status).send({ error: org.error });
      const draft = requireDraft(sqlite, id);
      if (!draft.ok) return reply.code(draft.status).send({ error: draft.error });
      const target = (req.body as { userId: string }).userId as string;
      const exists = sqlite.prepare(`SELECT id FROM users WHERE id = ?`).get(target) as unknown;
      if (!exists) return reply.code(404).send({ error: "not_found" });
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO event_participants (event_id, user_id, created_at) VALUES (?, ?, ?)`,
        )
        .run(id, target, Date.now());
      return reply.code(201).send({ eventId: id, userId: target });
    },
  );

  const removeParticipant = async (req: FastifyRequest, reply: FastifyReply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const params = req.params as { id: string; userId?: string };
    const body = req.body as { userId?: string } | undefined;
    const target = params?.userId ?? body?.userId;
    if (!target || typeof target !== "string") {
      return reply.code(422).send({ error: "validation_error" });
    }
    const org = requireOrganiser(sqlite, id, userId);
    if (!org.ok) return reply.code(org.status).send({ error: org.error });
    const draft = requireDraft(sqlite, id);
    if (!draft.ok) return reply.code(draft.status).send({ error: draft.error });
    const del = sqlite
      .prepare(`DELETE FROM event_participants WHERE event_id = ? AND user_id = ?`)
      .run(id, target);
    if (del.changes === 0) return reply.code(404).send({ error: "not_found" });
    return { eventId: id, userId: target, removed: true };
  };
  app.delete(
    "/api/v1/events/:id/participants",
    {
      schema: {
        body: {
          type: "object",
          required: ["userId"],
          properties: { userId: { type: "string", minLength: 1 } },
        },
      },
    },
    removeParticipant,
  );
  app.delete("/api/v1/events/:id/participants/:userId", removeParticipant);
}
