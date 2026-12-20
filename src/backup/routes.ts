import { createHash, timingSafeEqual } from "node:crypto";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppConfig } from "../config.js";
import { HttpError, forbidden, unauthorized } from "../http/errors.js";
import { rateLimitPresets } from "../security.js";
import { createBackupSnapshot, type BackupSnapshotResult } from "./snapshot.js";

export const SNAPSHOT_ROUTE = "/api/v1/backup/snapshot";

/**
 * Extract the bearer token from the Authorization header. The scheme match
 * is case-insensitive per RFC 7235; anything else (missing header, wrong
 * scheme, empty value) yields null.
 */
export function bearerToken(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer[ ]+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * Constant-time token comparison: both sides are hashed to SHA-256 digests
 * first, so neither the length nor the content of the secret influences
 * timing (timingSafeEqual requires equal-length inputs, which would leak
 * the expected length if compared directly).
 */
export function tokensMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Snapshots live next to the live database file (same filesystem → the
 * final rename is atomic). A ":memory:" database has no directory; the
 * snapshot then lands in the OS temp dir (dev/test setups only).
 */
export function snapshotDir(config: AppConfig): string {
  return config.databasePath === ":memory:" ? os.tmpdir() : path.dirname(config.databasePath);
}

/**
 * Pre-backup snapshot hook for zerobyte: POST /api/v1/backup/snapshot.
 *
 * Authentication is the scoped SNAPSHOT_HOOK_TOKEN bearer secret — not the
 * user session gate. The route is only registered when the token is
 * configured: unset/empty leaves the path unregistered (404 via the
 * not-found handler, fail closed) and never affects boot.
 *
 * Any failure responds non-2xx so the calling webhook fails closed and
 * aborts its volume snapshot instead of capturing an unverified state.
 */
export function registerBackupRoutes(app: FastifyInstance, config: AppConfig): void {
  if (!config.snapshotHookToken) return; // disabled — 404 via not-found handler

  // One snapshot at a time: better-sqlite3 rejects interleaved backups on
  // the same handle and the temp file name is per-process. A concurrent
  // webhook gets a clean 409 (non-2xx → caller fails closed) instead of a
  // half-finished race.
  let inFlight: Promise<BackupSnapshotResult> | null = null;

  // The hook takes no request body, and no body quirk may ever fail a
  // snapshot: a scoped parser discards whatever the caller sends (an empty
  // application/json body would otherwise be a 400, unknown content types a
  // 415). req.body intentionally carries the raw (string/buffer) payload —
  // the handler never reads it. Encapsulation keeps the default parsers for
  // every other route.
  app.register(async (scope) => {
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
      done(null, body);
    });
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => {
      done(null, body);
    });

    // bodyLimit keeps unauthenticated buffering small (this path skips the
    // session gate). Deliberately NOT 0: zerobyte sends a default JSON
    // backup-context body when the hook body field is left empty, and
    // rejecting every body would fail every nightly run. 64KB bounds the
    // exposure while tolerating any sane hook payload.
    scope.post(
      SNAPSHOT_ROUTE,
      { config: rateLimitPresets.backup, bodyLimit: 65_536 },
      async (req, reply) => {
        const token = bearerToken(req);
        if (!token) throw unauthorized();
        if (!tokensMatch(token, config.snapshotHookToken)) throw forbidden();

        if (inFlight) throw new HttpError(409, "snapshot_in_progress");
        // Assigned synchronously before any await: the guard is race-free by
        // construction (two requests cannot both pass the check above).
        inFlight = createBackupSnapshot(app.sqlite, { dir: snapshotDir(config) }).finally(() => {
          inFlight = null;
        });
        try {
          const result = await inFlight;
          app.log.info(
            { bytes: result.bytes, durationMs: result.durationMs },
            "backup snapshot written",
          );
          return reply.code(200).send({
            status: "ok",
            integrity: "ok",
            bytes: result.bytes,
            durationMs: result.durationMs,
          });
        } catch (err) {
          app.log.error({ err }, "backup snapshot failed");
          throw new HttpError(500, "snapshot_failed");
        }
      },
    );
  });
}
