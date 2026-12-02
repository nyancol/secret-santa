import type Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { EmailMessage, Mailer } from "../email/mailer.js";

declare module "fastify" {
  interface FastifyInstance {
    sqlite: Database.Database;
    db: BetterSQLite3Database;
    /** Publish email notifications (log transport by default, SMTP when configured). */
    mailer: Mailer;
    /** In-memory audit trail of outbound emails (same array as mailer.outbox). */
    mailOutbox: EmailMessage[];
  }
  interface FastifyRequest {
    userId?: string;
  }
}
