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
): Promise<string> {
  const now = Date.now();
  const existing = await db.select().from(users).where(eq(users.sub, sub)).limit(1);
  if (existing.length === 0) {
    const userId = randomUUID();
    await db.insert(users).values({ id: userId, sub, displayName, createdAt: now, updatedAt: now });
    return userId;
  }
  const userId = existing[0].id;
  await db.update(users).set({ displayName, updatedAt: now }).where(eq(users.id, userId));
  return userId;
}
