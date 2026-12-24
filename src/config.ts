import os from "node:os";
import path from "node:path";
import { parseOtelEnv } from "./observability/env.js";

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  databasePath: string;
  sessionSecret: string;
  cookieSecure: boolean;
  devLoginEnabled: boolean;
  appOrigin: string;
  oidcIssuer: string;
  oidcClientId: string;
  oidcClientSecret: string;
  oidcRedirectUri: string;
  oidcEnabled: boolean;
  oidcKnightsGroup: string;
  trustProxy: boolean;
  logLevel: string;
  rateLimitGlobalMax: number;
  shutdownTimeoutMs: number;
  adsEnabled: boolean;
  adsMaxMediaMb: number;
  adsMediaDir: string;
  giftMediaDir: string;
  brickEnabled: boolean;
  brickApiUrl: string;
  brickApiResource: string;
  brickClientId: string;
  brickClientSecret: string;
  watchdogIntervalMs: number;
  otelEndpoint: string;
  otelServiceName: string;
  otelEnvironment: string;
  otelServiceVersion: string;
  otelEnabled: boolean;
  feedbackGithubAppId: string;
  feedbackGithubPrivateKey: string;
  feedbackGithubInstallationId: string;
  feedbackGithubRepo: string;
  feedbackEnabled: boolean;
  /** Pre-backup snapshot hook token (zerobyte webhook): scoped M2M bearer
   * secret, NOT the user session gate. Optional — unset/empty disables
   * POST /api/v1/backup/snapshot (404, fail closed) without affecting boot. */
  snapshotHookToken: string;
  playlistDir: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpSecure: boolean;
  smtpFrom: string;
  emailEnabled: boolean;
  /** Email delivery mode: log (dev default, never sends), smtp (fail fast
   * without SMTP_HOST — preprod/prod), auto (send iff SMTP_HOST is set). */
  emailMode: "log" | "smtp" | "auto";
}

function trimmed(value: string | undefined): string {
  return (value ?? "").trim();
}

const VALID_LOG_LEVELS = new Set(["trace", "debug", "info", "warn", "error", "fatal", "silent"]);

function parseLogLevel(raw: string | undefined): string {
  const level = (raw ?? "info").trim().toLowerCase() || "info";
  if (!VALID_LOG_LEVELS.has(level)) {
    throw new Error(
      `Invalid config: LOG_LEVEL must be one of trace/debug/info/warn/error/fatal/silent (got "${raw}").`,
    );
  }
  return level;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid config: ${name} must be a positive integer (got "${raw}").`);
  }
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const databasePath = env.DATABASE_PATH?.trim() || "/data/app.db";
  const sessionSecret =
    env.SESSION_SECRET?.trim() ||
    (nodeEnv === "production" ? "" : "dev-only-secret-change-me-32-chars!!");
  if (!sessionSecret) {
    throw new Error(
      "Invalid config: SESSION_SECRET must be set in production (32+ chars recommended).",
    );
  }
  if (nodeEnv === "production" && sessionSecret.length < 32) {
    throw new Error("Invalid config: SESSION_SECRET must be at least 32 chars in production.");
  }
  const oidcIssuer = trimmed(env.OIDC_ISSUER);
  const oidcClientId = trimmed(env.OIDC_CLIENT_ID);
  const oidcClientSecret = trimmed(env.OIDC_CLIENT_SECRET);
  // Public origin of the app (scheme + host + optional port, no path).
  // Single host variable per deployment; the OIDC callback is derived from it
  // unless OIDC_REDIRECT_URI is set explicitly (explicit value always wins).
  const appOriginRaw = env.APP_ORIGIN?.trim() || `http://localhost:${env.PORT ?? "3000"}`;
  const appOrigin = appOriginRaw.replace(/\/+$/, "");
  const oidcRedirectUri = env.OIDC_REDIRECT_URI?.trim() || `${appOrigin}/api/auth/callback`;
  const oidcEnabled = Boolean(oidcIssuer && oidcClientId);
  const oidcKnightsGroup = (env.OIDC_KNIGHTS_GROUP ?? "chovaliers").trim() || "chovaliers";

  // Sponsored prank ads (banner v1) + Brique shame payment.
  const adsEnabled = (env.ADS_ENABLED ?? "true") !== "false";
  const adsMaxMediaMb = parsePositiveInt(env.ADS_MAX_MEDIA_MB, 2, "ADS_MAX_MEDIA_MB");
  const adsMediaDir =
    (env.ADS_MEDIA_DIR ?? "").trim() ||
    (databasePath === ":memory:"
      ? `${os.tmpdir()}/secret-santa-ads`
      : `${path.dirname(databasePath)}/ads`);
  const giftMediaDir =
    (env.GIFT_MEDIA_DIR ?? "").trim() ||
    (databasePath === ":memory:"
      ? `${os.tmpdir()}/secret-santa-receipts`
      : `${path.dirname(databasePath)}/receipts`);
  const brickEnabled = (env.BRICK_ENABLED ?? "false") === "true";
  const brickApiUrl = (env.BRICK_API_URL ?? "").trim().replace(/\/+$/, "");
  const brickApiResource = (env.BRICK_API_RESOURCE ?? "https://brique.patates.club").trim();
  const brickClientId = (env.BRICK_CLIENT_ID ?? "").trim();
  const brickClientSecret = (env.BRICK_CLIENT_SECRET ?? "").trim();
  const watchdogIntervalMs = parsePositiveInt(
    env.WATCHDOG_INTERVAL_MS,
    300000,
    "WATCHDOG_INTERVAL_MS",
  );
  if (brickEnabled && (!brickApiUrl || !brickClientId || !brickClientSecret)) {
    throw new Error(
      "Invalid config: BRICK_ENABLED=true requires BRICK_API_URL, BRICK_CLIENT_ID and BRICK_CLIENT_SECRET.",
    );
  }

  // Fail fast on malformed public origin / OIDC values.
  if (env.OIDC_ISSUER !== undefined && env.OIDC_ISSUER.trim() !== "") {
    try {
      const u = new URL(oidcIssuer);
      if (!["http:", "https:"].includes(u.protocol)) throw new Error("bad protocol");
    } catch {
      throw new Error(
        `Invalid OIDC config: OIDC_ISSUER is not a valid URL ("${oidcIssuer}"). Check issuer/client/redirect values.`,
      );
    }
  }
  if (oidcEnabled && !oidcClientSecret) {
    throw new Error(
      "Invalid OIDC config: OIDC_CLIENT_SECRET is required when OIDC_ISSUER and OIDC_CLIENT_ID are set.",
    );
  }
  try {
    const u = new URL(appOrigin);
    if (!["http:", "https:"].includes(u.protocol)) throw new Error("bad protocol");
  } catch {
    throw new Error(
      `Invalid config: APP_ORIGIN is not a valid URL ("${appOrigin}"). Expected e.g. "https://app.example.com".`,
    );
  }
  try {
    new URL(oidcRedirectUri);
  } catch {
    throw new Error(
      `Invalid OIDC config: OIDC_REDIRECT_URI is not a valid URL ("${oidcRedirectUri}").`,
    );
  }

  // Dev-only stub login: double-gated — explicit opt-in AND non-production.
  // The route is not registered at all unless this is true.
  const devLoginEnabled = (env.DEV_LOGIN ?? "false") === "true" && nodeEnv !== "production";

  // OTEL telemetry: lenient by design — never throws. Presence of a valid
  // http(s) endpoint enables export; unset/empty/invalid disables silently
  // (preprod/dev stay dark). Both prod and preprod run NODE_ENV=production,
  // so endpoint presence (not NODE_ENV) is the switch.
  // Parsing lives in observability/env.ts (shared with register.ts).
  const otel = parseOtelEnv(env as NodeJS.ProcessEnv);

  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid config: PORT must be a valid port number (got "${env.PORT}").`);
  }

  // Feedback → GitHub issues (GitHub App, mint-per-request). All three
  // credentials are optional as a group; when any is set, all are required.
  // Missing group = endpoint replies 503 feedback_not_configured.
  const feedbackGithubAppId = (env.FEEDBACK_GITHUB_APP_ID ?? "").trim();
  const feedbackGithubPrivateKey = (env.FEEDBACK_GITHUB_PRIVATE_KEY ?? "")
    .replace(/\\n/g, "\n")
    .trim();
  const feedbackGithubInstallationId = (env.FEEDBACK_GITHUB_INSTALLATION_ID ?? "").trim();
  const feedbackGithubRepo = (env.FEEDBACK_GITHUB_REPO ?? "nyancol/secret-santa").trim();
  const feedbackCreds = [
    feedbackGithubAppId,
    feedbackGithubPrivateKey,
    feedbackGithubInstallationId,
  ];
  const feedbackSome = feedbackCreds.some((v) => v !== "");
  if (feedbackSome && feedbackCreds.some((v) => v === "")) {
    throw new Error(
      "Invalid config: FEEDBACK_GITHUB_APP_ID, FEEDBACK_GITHUB_PRIVATE_KEY and FEEDBACK_GITHUB_INSTALLATION_ID must all be set together.",
    );
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(feedbackGithubRepo)) {
    throw new Error(
      `Invalid config: FEEDBACK_GITHUB_REPO must be "owner/repo" (got "${feedbackGithubRepo}").`,
    );
  }
  if (feedbackSome && !/^\d+$/.test(feedbackGithubAppId)) {
    throw new Error("Invalid config: FEEDBACK_GITHUB_APP_ID must be numeric.");
  }
  if (feedbackSome && !/^\d+$/.test(feedbackGithubInstallationId)) {
    throw new Error("Invalid config: FEEDBACK_GITHUB_INSTALLATION_ID must be numeric.");
  }

  // Email notifications on publish (draw). OIDC provides the address: the
  // login callback persists the `email` claim to users.email. Transport is
  // endpoint-gated like OTEL: SMTP_HOST unset = log transport (dev default,
  // always recorded to the in-memory outbox for tests/preprod inspection);
  // SMTP_HOST set = real SMTP delivery (prod) via the zero-dep client in
  // src/email/mailer.ts. Publish never fails because of email: per-recipient
  // failures are logged + recorded as failed/skipped in event_notifications.
  const smtpHost = (env.SMTP_HOST ?? "").trim();
  const smtpPort = parsePositiveInt(env.SMTP_PORT, 587, "SMTP_PORT");
  const smtpUser = (env.SMTP_USER ?? "").trim();
  const smtpPass = (env.SMTP_PASS ?? "").trim();
  const smtpSecure = (env.SMTP_SECURE ?? "false") === "true";
  let smtpFrom = (env.SMTP_FROM ?? "").trim();
  if (!smtpFrom) {
    try {
      smtpFrom = `Secret Santa <noreply@${new URL(appOrigin).hostname}>`;
    } catch {
      smtpFrom = "Secret Santa <noreply@example.com>";
    }
  }

  // Explicit delivery mode per phase. Dev stays log-only (never sends, even
  // if SMTP creds leak into the shell); preprod/prod pin `smtp` so a missing
  // SMTP_HOST fails fast at boot instead of silently not sending. `auto`
  // (non-dev default) sends iff SMTP_HOST is set — handy for one-off checks.
  const rawEmailMode = (env.EMAIL_MODE ?? "").trim().toLowerCase();
  if (
    rawEmailMode !== "" &&
    rawEmailMode !== "log" &&
    rawEmailMode !== "smtp" &&
    rawEmailMode !== "auto"
  ) {
    throw new Error(`Invalid config: EMAIL_MODE must be log/smtp/auto (got "${env.EMAIL_MODE}").`);
  }
  const emailMode = (rawEmailMode || (nodeEnv === "development" ? "log" : "auto")) as
    "log" | "smtp" | "auto";
  if (emailMode === "smtp" && !smtpHost) {
    throw new Error("Invalid config: EMAIL_MODE=smtp requires SMTP_HOST to be set.");
  }

  // Pre-backup snapshot hook (zerobyte webhook target). A scoped machine-to-
  // machine bearer secret — not the user session gate. Optional by design:
  // unset/empty leaves POST /api/v1/backup/snapshot unregistered (404, fail
  // closed) and never blocks boot. Prod fetches it at boot from OpenBao
  // (secret/santa/prod/backup field hook_secret via docker/prod-
  // entrypoint.mjs); preprod from .env.preprod (secret/santa/preprod/backup).
  // The value is never committed or logged — reference the vault path only.
  const snapshotHookToken = (env.SNAPSHOT_HOOK_TOKEN ?? "").trim();
  // The endpoint bypasses the session gate on a route that is also reachable
  // through Caddy, so a present-but-weak token is a brute-forceable
  // credential: same bar as SESSION_SECRET above (production only — unset
  // stays free, presence demands strength).
  if (nodeEnv === "production" && snapshotHookToken !== "" && snapshotHookToken.length < 32) {
    throw new Error(
      "Invalid config: SNAPSHOT_HOOK_TOKEN must be at least 32 chars in production (or unset to disable the endpoint).",
    );
  }

  return {
    port,
    host: env.HOST ?? "0.0.0.0",
    nodeEnv,
    databasePath,
    sessionSecret,
    devLoginEnabled,
    cookieSecure:
      env.COOKIE_SECURE !== undefined ? env.COOKIE_SECURE === "true" : nodeEnv === "production",
    appOrigin,
    oidcIssuer,
    oidcClientId,
    oidcClientSecret,
    oidcRedirectUri,
    oidcEnabled,
    oidcKnightsGroup,
    trustProxy: (env.TRUST_PROXY ?? "true") === "true",
    logLevel: parseLogLevel(env.LOG_LEVEL),
    rateLimitGlobalMax: parsePositiveInt(env.RATE_LIMIT_GLOBAL_MAX, 600, "RATE_LIMIT_GLOBAL_MAX"),
    shutdownTimeoutMs: parsePositiveInt(env.SHUTDOWN_TIMEOUT_MS, 9000, "SHUTDOWN_TIMEOUT_MS"),
    adsEnabled,
    adsMaxMediaMb,
    adsMediaDir,
    giftMediaDir,
    brickEnabled,
    brickApiUrl,
    brickApiResource,
    brickClientId,
    brickClientSecret,
    watchdogIntervalMs,
    otelEndpoint: otel.endpoint,
    otelServiceName: otel.serviceName,
    otelEnvironment: otel.environment,
    otelServiceVersion: otel.serviceVersion,
    otelEnabled: otel.enabled,
    feedbackGithubAppId,
    feedbackGithubPrivateKey,
    feedbackGithubInstallationId,
    feedbackGithubRepo,
    feedbackEnabled: feedbackSome,
    snapshotHookToken,
    // Christmas playlist: host directory holding normal/ + metal/ subdirs.
    // PLAYLIST_DIR wins when set (container path via compose); otherwise the
    // host path PLAYLIST_HOST_DIR is used directly (dev/preprod checkouts);
    // missing/empty at runtime = empty playlist (UI hides the toggle).
    playlistDir: env.PLAYLIST_DIR?.trim() || env.PLAYLIST_HOST_DIR?.trim() || "/data/playlist",
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    smtpSecure,
    smtpFrom,
    emailEnabled: emailMode !== "log" && Boolean(smtpHost),
    emailMode,
  };
}
