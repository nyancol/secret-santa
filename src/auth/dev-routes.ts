import type { FastifyInstance } from "fastify";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { AppConfig } from "../config.js";
import { signSession, sessionCookieName, SESSION_MAX_AGE_SECONDS } from "./session.js";
import { rateLimitPresets } from "../security.js";
import { findOrCreateUserBySub, cleanEmail } from "./users.js";

const NAME_RE = /^[a-zA-Z0-9_-]{1,32}$/;

/**
 * Dev-only stub login. The caller MUST double-gate registration:
 * only register when `config.devLoginEnabled` is true (DEV_LOGIN=true
 * AND non-production). In production this route must not exist at all.
 *
 * Mints a real session through the same mechanism as the OIDC callback
 * (users upsert by `sub`, jose-signed cookie) so everything downstream
 * (owner scoping, 403s) behaves identically. Stub identities use
 * `sub = "dev:<name>"` so they are distinguishable from OIDC users.
 * The dev identity gets a synthetic `<name>@example.test` address unless
 * an explicit `email` is provided (mirrors the OIDC `email` claim path so
 * publish notifications can be exercised in tests/dev), and an optional
 * `picture` mirrors the OIDC `picture` claim path so PocketID avatars can
 * be exercised in tests/dev without a real provider.
 */
export function registerDevLoginRoute(
  app: FastifyInstance,
  deps: { config: AppConfig; db: BetterSQLite3Database },
) {
  const { config, db } = deps;

  // Side-effect-free probe so the UI can show a dev-login form only when
  // this route exists. Unregistered (404) in production — same gating.
  app.get("/api/auth/dev-login", async () => ({ enabled: true }));

  app.post(
    "/api/auth/dev-login",
    {
      config: rateLimitPresets.auth,
      schema: {
        body: {
          type: "object",
          properties: {
            user: { type: "string" },
            email: { type: "string" },
            picture: { type: "string" },
          },
        },
      },
    },
    async (req, reply) => {
      const body =
        (req.body as
          | {
              user?: string;
              email?: string;
              picture?: string;
            }
          | undefined) ?? {};
      const name = (body.user ?? "dev").trim() || "dev";
      if (!NAME_RE.test(name)) {
        return reply.code(400).send({ error: "invalid_user_name" });
      }
      const email =
        body.email !== undefined ? cleanEmail(body.email) : `${name.toLowerCase()}@example.test`;
      if (body.email !== undefined && email === null) {
        return reply.code(400).send({ error: "invalid_email" });
      }
      const sub = `dev:${name.toLowerCase()}`;
      // Dev identities are knights by default so the marketing studio and
      // other knight-gated flows can be exercised without OIDC groups.
      // The synthetic address mirrors the OIDC `email` claim path so publish
      // notifications can be exercised in tests/dev. The optional `picture`
      // mirrors the OIDC `picture` claim path (provider truth on explicit
      // login, untouched when omitted).
      const userId = await findOrCreateUserBySub(db, sub, name, email, {
        isKnight: true,
        // string -> persist (cleaned); undefined (claim withheld) -> keep.
        avatarUrl: body.picture,
      });
      const jwt = await signSession(config.sessionSecret, userId);
      reply.setCookie(sessionCookieName(), jwt, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
      req.log.warn(
        { sub, userId },
        "DEV_LOGIN used — test identity only, never enable in production",
      );
      return { id: userId, displayName: name, email };
    },
  );
}
