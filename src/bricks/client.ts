import type { AppConfig } from "../config.js";

export interface BrickHolders {
  blue: { holderId: number; holderName: string } | null;
  red: { holderId: number; holderName: string } | null;
}

interface TokenCache {
  token: string;
  exp: number;
}

let cached: TokenCache | null = null;

function baseUrl(config: AppConfig): string {
  return config.brickApiUrl.replace(/\/+$/, "");
}

/** PocketID client_credentials token (resource = Brique API identifier = aud). */
export async function getBrickToken(config: AppConfig): Promise<string> {
  if (!config.brickEnabled) throw new Error("brick_not_configured");
  if (cached && cached.exp > Date.now() + 30_000) return cached.token;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`${config.oidcIssuer.replace(/\/+$/, "")}/api/oidc/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.brickClientId,
        client_secret: config.brickClientSecret,
        resource: config.brickApiResource,
        scope: "read:bricks write:bricks",
      }).toString(),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`brick_token_failed: ${res.status}`);
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new Error("brick_token_empty");
    cached = {
      token: data.access_token,
      exp: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return cached.token;
  } finally {
    clearTimeout(timer);
  }
}

async function brickFetch(
  config: AppConfig,
  path: string,
  init: RequestInit & { auth?: boolean } = {},
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
    if (init.auth !== false) {
      const token = await getBrickToken(config);
      headers.Authorization = `Bearer ${token}`;
    }
    return await fetch(`${baseUrl(config)}${path}`, { ...init, headers, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Public endpoint — no auth needed, but harmless to call directly. */
export async function getBrickHolders(config: AppConfig): Promise<BrickHolders> {
  const res = await brickFetch(config, "/api/bricks", { auth: false });
  if (!res.ok) throw new Error(`brick_holders_failed: ${res.status}`);
  const rows = (await res.json()) as Array<{
    color: string;
    holderId: number;
    holderName: string;
  }>;
  const out: BrickHolders = { blue: null, red: null };
  for (const r of rows) {
    if (r.color === "blue") out.blue = { holderId: r.holderId, holderName: r.holderName };
    if (r.color === "red") out.red = { holderId: r.holderId, holderName: r.holderName };
  }
  return out;
}

export interface BrickTransfer {
  id: number;
  fromId: number | null;
  fromName: string | null;
  toId: number;
  toName: string;
}

/** Brique user lookup by sub or numeric id (`GET /api/users/:identifier`).
 * Same PocketID issuer on both apps, so a shared OIDC sub matches exactly;
 * dev users match too (`dev:<name>` on both sides). Returns null on 404 so
 * callers can fall back to name matching. */
export async function getBriqueUserBySub(
  config: AppConfig,
  sub: string,
): Promise<{ id: number; displayName: string; role: string } | null> {
  const res = await brickFetch(config, `/api/users/${encodeURIComponent(sub)}`, { auth: true });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`brick_user_lookup_failed: ${res.status}`);
  const data = (await res.json()) as { id: number; displayName: string; role: string };
  if (typeof data.id !== "number") return null;
  return data;
}

/** Public transfer history — used to resolve a Santa displayName to a Brique user id. */
export async function getBrickTransfers(config: AppConfig): Promise<BrickTransfer[]> {
  const res = await brickFetch(config, "/api/transfers", { auth: false });
  if (!res.ok) throw new Error(`brick_transfers_failed: ${res.status}`);
  const rows = (await res.json()) as Array<{
    id: number;
    fromId: number | null;
    fromName: string | null;
    toId: number;
    toName: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    fromId: r.fromId,
    toId: r.toId,
    fromName: r.fromName,
    toName: r.toName,
  }));
}

export interface TransferResult {
  transferId: number;
  holderId: number;
  holderName: string;
}

/** Direct user-to-user transfer without the bot holding (verified staging). */
export async function transferBrick(
  config: AppConfig,
  color: "red" | "blue",
  to: number,
  description: string,
): Promise<TransferResult> {
  const res = await brickFetch(config, `/api/bricks/${color}/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, description }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`brick_transfer_failed: ${res.status} ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    transferId: number;
    holderId: number;
    holderName: string;
  };
  return data;
}

/** Blue seize (bot becomes holder). Prefer transfer when the target is known. */
export async function seizeBlue(config: AppConfig, description: string): Promise<TransferResult> {
  const res = await brickFetch(config, "/api/bricks/blue/seize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ description }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`brick_seize_failed: ${res.status} ${body.slice(0, 200)}`);
  }
  return (await res.json()) as TransferResult;
}

/** Test hook: clear the in-memory token cache. */
export function __clearBrickTokenCache(): void {
  cached = null;
}
