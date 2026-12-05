import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Drizzle table for `users` — the only table queried through the typed
 * drizzle `db` wrapper (simple CRUD in auth/). All other tables live in
 * db/index.ts MIGRATIONS (the source of truth) and are accessed via raw
 * `sqlite` queries. Do not re-add per-table mirrors here unless a query
 * actually uses them: the mirror rotted before (missing columns) because
 * nothing enforced sync.
 */

export const users = sqliteTable("users", {
  id: text("id").primaryKey(), // local user id (uuid)
  sub: text("sub").notNull().unique(), // OIDC subject
  displayName: text("display_name"),
  // Email address from the OIDC `email` claim (null when the provider
  // withholds it). Used for publish notifications; never exposed in the
  // public user directory.
  email: text("email"),
  // PocketID profile picture URL from the OIDC `picture` claim (cleaned to
  // an http(s) URL; null when the provider withholds it). Rendered inside
  // the avatar shells with an initials fallback.
  avatarUrl: text("avatar_url"),
  isKnight: integer("is_knight").notNull().default(0),
  isMarketer: integer("is_marketer").notNull().default(0),
  brickHold: text("brick_hold"),
  brickSync: text("brick_sync").notNull().default("ok"),
  briqueUserId: integer("brique_user_id"),
  briqueTransferId: text("brique_transfer_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
