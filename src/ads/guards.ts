import type { FastifyInstance, FastifyRequest } from "fastify";
import type Database from "better-sqlite3";
import { getSqlite, requireUserId } from "../db/access.js";
import { HttpError } from "../http/errors.js";

export interface AdsUser {
  id: string;
  isKnight: boolean;
  isMarketer: boolean;
  briqueUserId: number | null;
  brickHold: string | null;
  brickSync: string;
}

export function getAdsUser(sqlite: Database.Database, userId: string): AdsUser | null {
  const row = sqlite
    .prepare(
      `SELECT id, is_knight, is_marketer, brick_hold, brick_sync, brique_user_id
       FROM users WHERE id = ?`,
    )
    .get(userId) as
    | {
        id: string;
        is_knight: number | null;
        is_marketer: number | null;
        brick_hold: string | null;
        brick_sync: string | null;
        brique_user_id: number | null;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    isKnight: Boolean(row.is_knight ?? 0),
    isMarketer: Boolean(row.is_marketer ?? 0),
    briqueUserId: row.brique_user_id,
    brickHold: row.brick_hold,
    brickSync: row.brick_sync ?? "ok",
  };
}

export function knightRequired(sqlite: Database.Database, req: FastifyRequest): AdsUser {
  const userId = requireUserId(req);
  const u = getAdsUser(sqlite, userId);
  if (!u) throw new HttpError(401, "unauthorized");
  if (!u.isKnight) throw new HttpError(403, "knight_required");
  return u;
}

/** Marketer = knight holding the blue brick. No Brique login is needed: the
 * service user performs all Brique reads/writes on the user's behalf. */
export function marketerRequired(sqlite: Database.Database, req: FastifyRequest): AdsUser {
  const u = knightRequired(sqlite, req);
  if (!u.isMarketer) throw new HttpError(403, "forbidden");
  return u;
}

export function getApp(app: FastifyInstance): Database.Database {
  return getSqlite(app);
}
