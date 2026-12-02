import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { users } from "../db/schema.js";

type Db = BetterSQLite3Database;

function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (t.length < 3 || t.length > 254 || t.includes(" ")) return null;
  const at = t.indexOf("@");
  if (at <= 0 || at !== t.lastIndexOf("@") || at === t.length - 1) return null;
  const domain = t.slice(at + 1);
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) return null;
  return t;
}

/**
 * Shared user upsert by OIDC/dev `sub`. Returns the local user id.
 * The OIDC provider is the source of truth for the email address: the
 * callback passes the `email` claim through and it is persisted to
 * users.email (null when the provider withholds it). An explicit `undefined`
 * email leaves the stored address untouched; an explicit `null` clears it.
 */
export async function findOrCreateUserBySub(
  db: Db,
  sub: string,
  displayName: string | null,
  email: string | null | undefined = undefined,
): Promise<string> {
  const now = Date.now();
  const existing = await db.select().from(users).where(eq(users.sub, sub)).limit(1);
  if (existing.length === 0) {
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      sub,
      displayName,
      email: email === undefined ? null : cleanEmail(email),
      createdAt: now,
      updatedAt: now,
    });
    return userId;
  }
  const userId = existing[0].id;
  const patch: { displayName: string | null; updatedAt: number; email?: string | null } = {
    displayName,
    updatedAt: now,
  };
  if (email !== undefined) patch.email = cleanEmail(email);
  await db.update(users).set(patch).where(eq(users.id, userId));
  return userId;
}
