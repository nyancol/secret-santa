import type { FastifyInstance, FastifyRequest } from "fastify";
import type Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { unauthorized } from "../http/errors.js";

export function getSqlite(app: FastifyInstance): Database.Database {
  return app.sqlite;
}

export function getDb(app: FastifyInstance): BetterSQLite3Database {
  return app.db;
}

/** Authenticated user id set by the session guard in app.ts. Throws 401 if missing. */
export function requireUserId(req: FastifyRequest): string {
  if (!req.userId) throw unauthorized();
  return req.userId;
}
