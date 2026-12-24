import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyInstance } from "fastify";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverOidc, registerAuthRoutes } from "./auth/routes.js";
import { registerDevLoginRoute } from "./auth/dev-routes.js";
import { sessionCookieName, verifySession } from "./auth/session.js";
import { type AppConfig } from "./config.js";
import { dbHealth, openDb, runMigrations } from "./db/index.js";
import { registerEventRoutes } from "./events/routes.js";
import { registerAddressRoutes } from "./addresses/routes.js";
import { registerProfileRoutes } from "./profiles/routes.js";
import { registerGiftReceiptRoutes } from "./gift-receipts/routes.js";
import { registerChristmasRoutes } from "./christmas/routes.js";
import { registerFeedbackRoutes } from "./feedback/routes.js";
import { registerBackupRoutes, SNAPSHOT_ROUTE } from "./backup/routes.js";
import { buildPinoOptions } from "./observability/logger.js";
import { packageVersion } from "./observability/env.js";
import { registerSecurity } from "./security.js";
import { HttpError } from "./http/errors.js";
import { createMailer } from "./email/mailer.js";

const PUBLIC_PATHS = new Set([
  "/api/health",
  "/api/auth/login",
  "/api/auth/callback",
  "/api/auth/dev-login", // only registered when DEV_LOGIN=true + non-production; 404 otherwise
  // Machine-to-machine snapshot hook: authenticated inside the route with the
  // SNAPSHOT_HOOK_TOKEN bearer secret (not the session gate). Only registered
  // when the token is configured; 404 otherwise (fail closed). The constant
  // keeps the allowlist and the route definition in lockstep.
  SNAPSHOT_ROUTE,
  "/api/v1/openapi.json",
]);

export interface BuildOptions {
  config: AppConfig;
  skipOidcDiscovery?: boolean;
}

export async function buildApp(
  opts: BuildOptions,
): Promise<{ app: FastifyInstance; oidcFailed?: Error }> {
  const { config } = opts;
  const app = Fastify({ logger: buildPinoOptions(config.logLevel), trustProxy: config.trustProxy });

  const { sqlite, db } = openDb(config.databasePath);
  runMigrations(sqlite);
  app.decorate("db", db);
  app.decorate("sqlite", sqlite);
  // Publish email notifications. Delivery mode is explicit per phase:
  // `log` (dev default) never touches the network even if SMTP_HOST is set;
  // `smtp` (preprod/prod) fails fast at boot without SMTP_HOST (see config);
  // `auto` sends iff SMTP_HOST is set. The outbox is always populated for
  // audit + test inspection.
  const mailerConfig = config.emailMode === "log" ? { ...config, smtpHost: "" } : config;
  if (config.emailMode === "log" && config.smtpHost) {
    app.log.warn("EMAIL_MODE=log: SMTP_HOST is set but will be ignored (dev never sends email)");
  }
  const mailer = createMailer(mailerConfig, app.log);
  app.decorate("mailer", mailer);
  app.decorate("mailOutbox", mailer.outbox);
  app.log.info(
    { emailMode: config.emailMode, smtpConfigured: Boolean(config.smtpHost) },
    "email delivery mode",
  );
  app.addHook("onClose", async () => {
    try {
      sqlite.close();
    } catch (err) {
      app.log.debug({ err }, "sqlite.close during onClose failed (ignoring)");
    }
  });

  await app.register(cookie);

  // Minimal same-origin UI: static files under public/ (index.html, event.html,
  // app.js, index.js, event.js, styles.css). No bundler, no external scripts.
  const publicRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
  await app.register(fastifyStatic, { root: publicRoot, prefix: "/", index: "index.html" });

  await registerSecurity(app, config);
  await app.register(swagger, {
    openapi: {
      openapi: "3.0.3",
      info: {
        title: "Secret Santa API",
        description:
          "Secret Santa events + sponsored prank ads (banner v1). Blue-brick hold: activating a campaign transfers the blue brick of shame via the Brique API to the marketer (fail-open pending_sync when Brique is down); losing blue revokes marketer and auto-closes the campaign via the watchdog.",
        version: packageVersion(),
      },
    },
  });

  // Session guard: /api/v1/* requires session; /api/auth/* requires session
  // except the public allowlist (login/callback/logout/me handled below).
  app.addHook("onRequest", async (req, reply) => {
    const urlPath = req.url.split("?")[0];
    if (!urlPath.startsWith("/api/")) return;
    if (PUBLIC_PATHS.has(urlPath)) return;
    if (!urlPath.startsWith("/api/auth/") && !urlPath.startsWith("/api/v1/")) return;
    const token = req.cookies?.[sessionCookieName()];
    const userId = token ? await verifySession(config.sessionSecret, token) : null;
    if (!userId) return reply.code(401).send({ error: "unauthorized" });
    req.userId = userId;
  });

  // GET / serves the UI entry point (via @fastify/static index.html).

  app.get("/api/health", async () => ({
    status: "ok",
    db: dbHealth(sqlite),
    service: "secret-santa",
    version: packageVersion(),
    uptime: Math.round(process.uptime()),
  }));

  app.get("/api/v1/openapi.json", async () => app.swagger());

  // Validation errors are 422 (spec-gated error shape), not Fastify's default 400.
  // All error responses share { error: code, details? } — 4xx codes never leak
  // stack traces or internal messages; 5xx always collapse to internal_error.
  app.setErrorHandler((err: Error & { validation?: unknown; statusCode?: number }, _req, reply) => {
    if (err?.validation) {
      return reply.code(422).send({ error: "validation_error" });
    }
    if (err instanceof HttpError) {
      if (err.statusCode >= 500) app.log.error({ err }, "unhandled error");
      const body: { error: string; details?: unknown } =
        err.details === undefined ? { error: err.code } : { error: err.code, details: err.details };
      return reply.code(err.statusCode).send(body);
    }
    const status =
      err?.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) {
      app.log.error({ err }, "unhandled error");
      return reply.code(500).send({ error: "internal_error" });
    }
    // Fastify built-ins (bad JSON, 429, etc.): generic code, no message leak.
    return reply.code(status).send({ error: "bad_request" });
  });

  registerEventRoutes(app, { config });
  registerAddressRoutes(app);
  registerProfileRoutes(app);
  registerGiftReceiptRoutes(app, config);
  registerChristmasRoutes(app, { config });
  registerFeedbackRoutes(app, { config });
  // Pre-backup snapshot hook (zerobyte webhook): registers only when
  // SNAPSHOT_HOOK_TOKEN is configured; otherwise 404 (fail closed).
  registerBackupRoutes(app, config);
  const { registerAdsRoutes } = await import("./ads/routes.js");
  registerAdsRoutes(app, config);
  const { registerLibraryRoutes } = await import("./ads/library.routes.js");
  registerLibraryRoutes(app, config);
  const { registerServeRoutes } = await import("./ads/serve.routes.js");
  registerServeRoutes(app, config);
  const { registerSponsoredRoutes } = await import("./ads/sponsored.routes.js");
  registerSponsoredRoutes(app);
  const { startBrickWatchdog } = await import("./bricks/watchdog.js");
  startBrickWatchdog(app, config);

  // OIDC discovery (fail fast on bad issuer unless skipped for tests).
  let oidcConfig: Awaited<ReturnType<typeof discoverOidc>> = null;
  let oidcFailed: Error | undefined;
  if (!opts.skipOidcDiscovery) {
    try {
      oidcConfig = await discoverOidc(config);
      if (oidcConfig) app.log.info(`OIDC discovery ok for issuer ${config.oidcIssuer}`);
      else
        app.log.warn(
          "OIDC not configured; /api/auth/login will return 503 until OIDC_ISSUER/OIDC_CLIENT_ID are set.",
        );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      app.log.error(`Invalid OIDC config: ${message}`);
      oidcFailed = err instanceof Error ? err : new Error(message);
    }
  }
  const getOidc = () => oidcConfig;

  registerAuthRoutes(app, { config, db, sqlite, log: app.log }, getOidc);
  if (config.devLoginEnabled) {
    app.log.warn(
      "DEV_LOGIN enabled — POST /api/auth/dev-login mints test sessions. Never enable in production.",
    );
    registerDevLoginRoute(app, { config, db });
  }

  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "not_found" });
    // SPA-style fallback: non-/api/ misses serve the UI entry point so page
    // routes (e.g. /event.html?id=...) work on reload. Static files that exist
    // are served by @fastify/static before this handler runs.
    return reply.sendFile("index.html");
  });

  return { app, oidcFailed };
}
