import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { users } from "../db/schema.js";

type Db = BetterSQLite3Database;

/** Minimal RFC-5322-ish email check (good enough for login claims + dev stub). */
export function cleanEmail(value: unknown): string | null {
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
 * Knight membership is cumulative: granted on sight via `opts.isKnight`,
 * never auto-revoked from login.
 */
export async function findOrCreateUserBySub(
  db: Db,
  sub: string,
  displayName: string | null,
  email: string | null | undefined = undefined,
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
      email: email === undefined ? null : cleanEmail(email),
      isKnight: opts.isKnight ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    });
    return userId;
  }
  const row = existing[0];
  const patch: Partial<{
    displayName: string | null;
    updatedAt: number;
    email: string | null;
    isKnight: number;
  }> = {
    displayName,
    updatedAt: now,
  };
  if (email !== undefined) patch.email = cleanEmail(email);
  // Cumulative knight role: grant on sight, never auto-revoke from login.
  if (opts.isKnight && !row.isKnight) patch.isKnight = 1;
  await db.update(users).set(patch).where(eq(users.id, row.id));
  return row.id;
}
