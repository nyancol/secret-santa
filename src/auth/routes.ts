import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import * as client from "openid-client";
import type { AppConfig } from "../config.js";
import { users } from "../db/schema.js";
import { signSession, sessionCookieName, SESSION_MAX_AGE_SECONDS } from "./session.js";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type Database from "better-sqlite3";
import { withSpan } from "../observability/trace.js";
import { rateLimitPresets } from "../security.js";
import { findOrCreateUserBySub } from "./users.js";
import { oidcIssuerHost, oidcProfileUrl } from "./oidc.js";

interface OidcDeps {
  config: AppConfig;
  db: BetterSQLite3Database;
  sqlite: Database.Database;
  log: unknown;
}

/** Discover OIDC config at boot; throws with a clear message on failure (fail-fast). */
export async function discoverOidc(config: AppConfig): Promise<client.Configuration | null> {
  if (!config.oidcEnabled) return null;
  const issuerHost = oidcIssuerHost(config.oidcIssuer);
  try {
    return await withSpan(
      "oidc.discovery",
      { "peer.service": issuerHost, endpoint: "discovery" },
      async () =>
        client.discovery(
          new URL(config.oidcIssuer),
          config.oidcClientId,
          config.oidcClientSecret || undefined,
        ),
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Invalid OIDC config: discovery failed for issuer "${config.oidcIssuer}" — ${message}. Check OIDC_ISSUER/OIDC_CLIENT_ID/OIDC_REDIRECT_URI.`,
    );
  }
}

const pkceStore = new Map<string, { verifier: string; state: string; exp: number }>();
const PKCE_TTL_MS = 10 * 60 * 1000;
const PKCE_MAX_ENTRIES = 1000;

function pkceSet(state: string, verifier: string): void {
  const now = Date.now();
  // Opportunistic prune: drop expired + enforce cap (oldest first, Map is insertion-ordered).
  if (pkceStore.size >= PKCE_MAX_ENTRIES) {
    for (const [k, v] of pkceStore) {
      if (v.exp <= now) pkceStore.delete(k);
      if (pkceStore.size < PKCE_MAX_ENTRIES) break;
    }
  }
  while (pkceStore.size >= PKCE_MAX_ENTRIES) {
    const oldest = pkceStore.keys().next().value as string | undefined;
    if (!oldest) break;
    pkceStore.delete(oldest);
  }
  pkceStore.set(state, { verifier, state, exp: now + PKCE_TTL_MS });
}

function pkceTake(state: string): { verifier: string; state: string } | undefined {
  const v = pkceStore.get(state);
  if (!v) return undefined;
  if (v.exp <= Date.now()) {
    pkceStore.delete(state);
    return undefined;
  }
  return v;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: OidcDeps,
  getOidc: () => client.Configuration | null,
) {
  const { config, db } = deps;

  app.get("/api/auth/login", { config: rateLimitPresets.auth }, async (req, reply) => {
    const oidc = getOidc();
    if (!oidc) return reply.code(503).send({ error: "auth_not_configured" });
    const verifier = client.randomPKCECodeVerifier();
    const challenge = await client.calculatePKCECodeChallenge(verifier);
    const state = randomUUID();
    pkceSet(state, verifier);
    const url = client.buildAuthorizationUrl(oidc, {
      redirect_uri: config.oidcRedirectUri,
      scope: "openid profile email groups",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
    });
    return reply.redirect(url.href);
  });

  app.get("/api/auth/callback", { config: rateLimitPresets.auth }, async (req, reply) => {
    const oidc = getOidc();
    if (!oidc) return reply.code(503).send({ error: "auth_not_configured" });
    const fullUrl = new URL(`${req.protocol}://${req.host}${req.url}`);
    const state = (req.query as { state?: string } | undefined)?.state;
    const stored = state ? pkceTake(state) : undefined;
    try {
      const issuerHost = oidcIssuerHost(config.oidcIssuer);
      const tokens = await withSpan(
        "oidc.callback",
        { "peer.service": issuerHost, endpoint: "authorization_code_grant" },
        async () =>
          client.authorizationCodeGrant(oidc, fullUrl, {
            pkceCodeVerifier: stored?.verifier,
            expectedState: stored ? state : undefined,
          }),
      );
      const claims = tokens.claims();
      if (!claims?.sub) return reply.code(401).send({ error: "invalid_token" });
      const sub = claims.sub;
      const oidcClaims = claims as Partial<{
        preferred_username: string;
        name: string;
        email: string;
        picture: string;
        groups: unknown;
      }>;
      const displayName =
        oidcClaims.preferred_username ?? oidcClaims.name ?? oidcClaims.email ?? null;
      // PocketID releases the `picture` claim with the `profile` scope
      // (built-in claim policy): the user's profile picture URL on the
      // PocketID host, publicly servable. The provider is the source of
      // truth, exactly like displayName/email: a missing claim clears the
      // stored URL so the UI falls back to initials.
      const avatarUrl = typeof oidcClaims.picture === "string" ? oidcClaims.picture : null;
      const groupsRaw = oidcClaims.groups;
      const groups = Array.isArray(groupsRaw)
        ? groupsRaw.filter((g): g is string => typeof g === "string")
        : typeof groupsRaw === "string"
          ? [groupsRaw]
          : [];
      // PocketID emits the technical group `name` (e.g. `chovaliers`), not the
      // friendly display name — compare case-insensitively so `Chovaliers`,
      // `CHOVALIERS`, etc. all match the configured OIDC_KNIGHTS_GROUP slug.
      const wantKnight = config.oidcKnightsGroup.trim().toLowerCase();
      const isKnight =
        wantKnight !== "" && groups.some((g) => g.trim().toLowerCase() === wantKnight);
      // The OIDC provider is the source of truth for the email address:
      // persist the `email` claim so publish notifications can reach
      // participants. Missing/invalid claim => null (notification skipped).
      const email =
        typeof oidcClaims.email === "string" && oidcClaims.email.includes("@")
          ? oidcClaims.email.trim()
          : null;
      const userId = await findOrCreateUserBySub(db, sub, displayName, email, {
        isKnight,
        avatarUrl,
      });
      if (state) pkceStore.delete(state);
      const jwt = await signSession(config.sessionSecret, userId);
      reply.setCookie(sessionCookieName(), jwt, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
      return reply.redirect("/");
    } catch (err) {
      req.log.error({ err }, "OIDC callback failed");
      return reply.code(401).send({ error: "login_failed" });
    }
  });

  app.post("/api/auth/logout", async (_req, reply) => {
    reply.clearCookie(sessionCookieName(), {
      path: "/",
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: "lax",
    });
    return { ok: true };
  });

  app.get("/api/auth/me", async (req, reply) => {
    const userId = req.userId;
    if (!userId) return reply.code(401).send({ error: "unauthorized" });
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (rows.length === 0) return reply.code(401).send({ error: "unauthorized" });
    const r = rows[0];
    return {
      id: r.id,
      displayName: r.displayName,
      email: r.email ?? null,
      avatarUrl: r.avatarUrl ?? null,
      // Where the header avatar links for "manage my profile": the IdP's own
      // account page (PocketID at <issuer>/settings/account). The issuer is
      // not secret; null when OIDC login is not configured (dev) — the
      // header then renders the avatar without the link. A dev-login user
      // (DEV_LOGIN=true with OIDC still configured) has no IdP session and
      // will see the IdP's login page on the other side of the link.
      profileUrl: config.oidcEnabled ? oidcProfileUrl(config.oidcIssuer) : null,
      isKnight: Boolean(r.isKnight ?? 0),
      isMarketer: Boolean(r.isMarketer ?? 0),
    };
  });
}
