import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { users } from "../db/schema.js";

type Db = BetterSQLite3Database;

/** Shared user upsert by OIDC/dev `sub`. Returns the local user id. */
export async function findOrCreateUserBySub(
  db: Db,
  sub: string,
  displayName: string | null,
  opts: { isKnight?: boolean } = {},
): Promise<string> {
  const now = Date.now();
  const existing = await db.select().from(users).where(eq(users.sub, sub)).limit(1);
  if (existing.length === 0) {
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      sub,
      displayName,
      isKnight: opts.isKnight ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    });
    return userId;
  }
  const row = existing[0];
  const patch: Partial<{ displayName: string | null; updatedAt: number; isKnight: number }> = {
    displayName,
    updatedAt: now,
  };
  // Cumulative knight role: grant on sight, never auto-revoke from login.
  if (opts.isKnight && !row.isKnight) patch.isKnight = 1;
  await db.update(users).set(patch).where(eq(users.id, row.id));
  return row.id;
}
