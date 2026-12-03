import type Database from "better-sqlite3";
import type { AppConfig } from "../config.js";
import { getBrickHolders, getBriqueUserBySub, getBrickTransfers } from "./client.js";

/**
 * Resolve a Santa user to their Brique user id WITHOUT requiring a Brique
 * login: the service user does the lookup. Order: stored id → exact OIDC
 * `sub` match (`GET /api/users/by-sub`) → displayName match on holders →
 * displayName match on transfer history. Cached on the user row on any hit.
 * Returns null when unresolvable (unknown name/sub or Brique unreachable).
 */
export async function resolveBriqueUserId(
  config: AppConfig,
  sqlite: Database.Database,
  santaUserId: string,
): Promise<number | null> {
  const row = sqlite
    .prepare(`SELECT brique_user_id, display_name, sub FROM users WHERE id = ?`)
    .get(santaUserId) as
    { brique_user_id: number | null; display_name: string | null; sub: string | null } | undefined;
  if (row?.brique_user_id != null) return row.brique_user_id;
  if (!config.brickEnabled) return null;
  const store = (id: number) => {
    sqlite.prepare(`UPDATE users SET brique_user_id = ? WHERE id = ?`).run(id, santaUserId);
    return id;
  };
  // Exact match on the shared OIDC sub (same PocketID issuer both apps).
  // Missing endpoint (404) falls through to name matching, as does any
  // other service-call failure (e.g. bad service credentials): the public
  // holders/transfers endpoints may still resolve the knight.
  if (row?.sub) {
    try {
      const hit = await getBriqueUserBySub(config, row.sub);
      if (hit) return store(hit.id);
    } catch {
      /* fall through to name matching below */
    }
  }
  const displayName = row?.display_name?.trim();
  if (!displayName) return null;
  const needle = displayName.toLowerCase();
  try {
    const holders = await getBrickHolders(config);
    const candidates: Array<{ id: number; name: string }> = [];
    if (holders.blue) candidates.push({ id: holders.blue.holderId, name: holders.blue.holderName });
    if (holders.red) candidates.push({ id: holders.red.holderId, name: holders.red.holderName });
    const hit = candidates.find((n) => n.name.toLowerCase() === needle);
    if (hit) return store(hit.id);
  } catch {
    return null;
  }
  try {
    const transfers = await getBrickTransfers(config);
    for (const tr of transfers) {
      if (tr.toName?.toLowerCase() === needle) return store(tr.toId);
      if (tr.fromName?.toLowerCase() === needle && tr.fromId != null) return store(tr.fromId);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Reverse lookup: find the Santa knight behind a Brique holder id.
 * Order: stored `brique_user_id` → case-insensitive `display_name` match
 * against the Brique holder name (covers knights that never claimed the
 * marketer role, so their id was never cached).
 */
export function findSantaUserForBriqueHolder(
  sqlite: Database.Database,
  briqueId: number,
  holderName: string | null,
): { id: string } | undefined {
  const byId = sqlite
    .prepare(`SELECT id FROM users WHERE brique_user_id = ? AND is_knight = 1 LIMIT 1`)
    .get(briqueId) as { id: string } | undefined;
  if (byId) return byId;
  if (holderName) {
    const needle = holderName.trim().toLowerCase();
    if (needle) {
      const byName = sqlite
        .prepare(`SELECT id FROM users WHERE is_knight = 1 AND lower(display_name) = ? LIMIT 1`)
        .get(needle) as { id: string } | undefined;
      if (byName) return byName;
    }
  }
  return undefined;
}
