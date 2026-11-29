import type Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

declare module "fastify" {
  interface FastifyInstance {
    sqlite: Database.Database;
    db: BetterSQLite3Database;
  }
  interface FastifyRequest {
    userId?: string;
  }
}
