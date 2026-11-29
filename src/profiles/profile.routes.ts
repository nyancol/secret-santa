import type { FastifyInstance } from "fastify";
import { validateAddress } from "../addresses/validation.js";
import { getEvent, requireMember } from "../events/authz.js";
import { getSqlite, requireUserId } from "../db/access.js";
import { profileBodySchema, toProfileJson } from "./profile-helpers.js";
import type { ProfileRow } from "./profile-helpers.js";

export function registerShippingProfileRoutes(app: FastifyInstance): void {
  // ── Own shipping profile (upsert) ──
  app.put(
    "/api/v1/events/:id/profile",
    { schema: { body: profileBodySchema } },
    async (req, reply) => {
      const sqlite = getSqlite(app);
      const userId = requireUserId(req);
      const { id } = req.params as { id: string };
      const ev = getEvent(sqlite, id);
      if (!ev) return reply.code(404).send({ error: "not_found" });
      const check = requireMember(sqlite, id, userId);
      if (!check.ok) return reply.code(check.status).send({ error: check.error });
      const b = (req.body ?? {}) as Partial<{
        recipientName: string;
        addressLine1: string;
        addressLine2: string;
        city: string;
        postalCode: string;
        country: string;
        phone: string;
        notes: string;
      }>;
      const fieldErrors = validateAddress({
        addressLine1: b.addressLine1,
        city: b.city,
        postalCode: b.postalCode,
        country: b.country,
      });
      if (Object.keys(fieldErrors).length > 0)
        return reply.code(422).send({ error: "validation_error", details: fieldErrors });
      const now = Date.now();
      sqlite
        .prepare(
          `INSERT INTO participant_profiles
         (event_id, user_id, recipient_name, address_line1, address_line2, city, postal_code, country, phone, notes, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (event_id, user_id) DO UPDATE SET
           recipient_name = excluded.recipient_name, address_line1 = excluded.address_line1,
           address_line2 = excluded.address_line2, city = excluded.city, postal_code = excluded.postal_code,
           country = excluded.country, phone = excluded.phone, notes = excluded.notes, updated_at = excluded.updated_at`,
        )
        .run(
          id,
          userId,
          b.recipientName ?? null,
          b.addressLine1 ?? null,
          b.addressLine2 ?? null,
          b.city ?? null,
          b.postalCode ?? null,
          b.country ?? null,
          b.phone ?? null,
          b.notes ?? null,
          now,
        );
      const row = sqlite
        .prepare(`SELECT * FROM participant_profiles WHERE event_id = ? AND user_id = ?`)
        .get(id, userId) as ProfileRow | undefined;
      return { eventId: id, userId, profile: toProfileJson(row ?? null) };
    },
  );
}
