import type { FastifyInstance } from "fastify";
import { requireOrganiser } from "./authz.js";
import { getSqlite, requireUserId } from "../db/access.js";

/**
 * Publish notification audit trail (organiser-only: rows contain recipient
 * email addresses, which must never leak to other participants).
 */
export function registerNotificationRoutes(app: FastifyInstance): void {
  app.get("/api/v1/events/:id/notifications", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const org = requireOrganiser(sqlite, id, userId);
    if (!org.ok) return reply.code(org.status).send({ error: org.error });
    let rows: {
      user_id: string;
      display_name: string | null;
      type: string;
      status: string;
      recipient_email: string | null;
      created_at: number;
    }[];
    try {
      rows = sqlite
        .prepare(
          `SELECT n.user_id AS user_id, u.display_name AS display_name, n.type AS type,
                  n.status AS status, n.recipient_email AS recipient_email, n.created_at AS created_at
           FROM event_notifications n LEFT JOIN users u ON u.id = n.user_id
           WHERE n.event_id = ? ORDER BY n.created_at`,
        )
        .all(id) as typeof rows;
    } catch {
      // Pre-migration DBs (no event_notifications table yet): empty trail.
      rows = [];
    }
    return {
      eventId: id,
      notifications: rows.map((r) => ({
        userId: r.user_id,
        displayName: r.display_name ?? null,
        type: r.type,
        status: r.status,
        recipientEmail: r.recipient_email,
        createdAt: r.created_at,
      })),
    };
  });
}
