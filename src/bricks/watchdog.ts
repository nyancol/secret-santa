import type { FastifyInstance } from "fastify";
import { getSqlite } from "../db/access.js";
import { getBrickHolders } from "./client.js";
import { findSantaUserForBriqueHolder, resolveBriqueUserId } from "./resolve.js";
import { withSpan } from "../observability/trace.js";
import type { AppConfig } from "../config.js";

export interface WatchdogResult {
  checked: boolean;
  match: boolean | null;
  action: "ok" | "revoke" | "unreachable" | "no-marketer" | "promote" | "disabled";
}

/**
 * Compare the local marketer against Brique blue holder. Brique is the source
 * of truth both ways: mismatch revokes marketer (knight kept) and auto-closes
 * the active campaign; a blue holder with no local marketer is promoted when
 * they map to a Santa knight (brick taken in the Brique app). Single-flight
 * via module flag; Brique unreachable keeps state and records unreachable.
 */
let running = false;

export async function checkMarketerOnce(
  app: FastifyInstance,
  config: AppConfig,
): Promise<WatchdogResult> {
  if (!config.brickEnabled) return { checked: false, match: null, action: "disabled" };
  if (running) return { checked: false, match: null, action: "ok" };
  running = true;
  try {
    return await withSpan("brick.watchdog", { placement: "top-header" }, async () => {
      const sqlite = getSqlite(app);
      let holders: Awaited<ReturnType<typeof getBrickHolders>>;
      try {
        holders = await getBrickHolders(config);
      } catch (err) {
        app.log.warn({ err }, "brick watchdog: Brique unreachable, keeping state");
        sqlite
          .prepare(
            `INSERT INTO marketer_checks (checked_at, blue_holder_brique_id, match, action, created_at)
             VALUES (?, NULL, 0, 'unreachable', ?)`,
          )
          .run(Date.now(), Date.now());
        return { checked: true, match: null, action: "unreachable" as const };
      }
      const blueId = holders.blue?.holderId ?? null;
      const blueName = holders.blue?.holderName ?? null;
      const local = sqlite
        .prepare(`SELECT id, brique_user_id FROM users WHERE is_marketer = 1 LIMIT 1`)
        .get() as { id: string; brique_user_id: number | null } | undefined;
      const now = Date.now();
      if (!local) {
        // No local marketer: promote the blue holder when they map to a
        // Santa knight (brick taken directly in the Brique app).
        if (blueId != null) {
          try {
            const santa = findSantaUserForBriqueHolder(sqlite, blueId, blueName);
            if (santa) {
              sqlite.transaction(() => {
                sqlite.prepare(`UPDATE users SET is_marketer = 0 WHERE is_marketer = 1`).run();
                sqlite
                  .prepare(
                    `UPDATE users SET is_marketer = 1, brick_hold = 'blue', brick_sync = 'ok',
                     brique_user_id = COALESCE(?, brique_user_id), updated_at = ? WHERE id = ?`,
                  )
                  .run(blueId, now, santa.id);
                sqlite
                  .prepare(
                    `INSERT INTO marketer_checks (checked_at, blue_holder_brique_id, match, action, created_at)
                     VALUES (?, ?, 1, 'promote', ?)`,
                  )
                  .run(now, blueId, now);
              })();
              return { checked: true, match: true, action: "promote" as const };
            }
          } catch {
            // Fall through to the no-marketer audit below.
          }
        }
        sqlite
          .prepare(
            `INSERT INTO marketer_checks (checked_at, blue_holder_brique_id, match, action, created_at)
             VALUES (?, ?, 1, 'no-marketer', ?)`,
          )
          .run(now, blueId, now);
        return { checked: true, match: true, action: "no-marketer" as const };
      }
      if (local.brique_user_id === blueId) {
        sqlite
          .prepare(
            `INSERT INTO marketer_checks (checked_at, blue_holder_brique_id, match, action, created_at)
             VALUES (?, ?, 1, 'ok', ?)`,
          )
          .run(now, blueId, now);
        return { checked: true, match: true, action: "ok" as const };
      }
      // Stored Brique id may be missing/stale (marketer granted while Brique
      // was off, or identity never cached): re-resolve before revoking so a
      // true holder isn't kicked on a bookkeeping mismatch.
      if (blueId != null) {
        try {
          const resolved = await resolveBriqueUserId(config, sqlite, local.id);
          if (resolved != null && resolved === blueId) {
            sqlite
              .prepare(
                `INSERT INTO marketer_checks (checked_at, blue_holder_brique_id, match, action, created_at)
                 VALUES (?, ?, 1, 'ok', ?)`,
              )
              .run(now, blueId, now);
            return { checked: true, match: true, action: "ok" as const };
          }
        } catch {
          // Fall through to handoff handling below.
        }
      }
      // Handoff: revoke marketer (keep knight), auto-close active campaign.
      const txn = sqlite.transaction(() => {
        sqlite
          .prepare(`UPDATE users SET is_marketer = 0, brick_hold = NULL WHERE id = ?`)
          .run(local.id);
        sqlite
          .prepare(`UPDATE campaigns SET status = 'closed', updated_at = ? WHERE status = 'active'`)
          .run(now);
        sqlite
          .prepare(
            `INSERT INTO marketer_checks (checked_at, blue_holder_brique_id, match, action, created_at)
             VALUES (?, ?, 0, 'revoke', ?)`,
          )
          .run(now, blueId, now);
      });
      txn();
      app.log.info(
        { previousMarketer: local.id, blueHolder: blueId },
        "brick watchdog: marketer revoked + campaign closed (brick handoff)",
      );
      return { checked: true, match: false, action: "revoke" as const };
    });
  } finally {
    running = false;
  }
}

export function startBrickWatchdog(app: FastifyInstance, config: AppConfig): void {
  if (!config.brickEnabled) {
    app.log.info("brick watchdog disabled (BRICK_ENABLED=false)");
    return;
  }
  const timer = setInterval(() => {
    checkMarketerOnce(app, config).catch((err) =>
      app.log.warn({ err }, "brick watchdog tick failed"),
    );
  }, config.watchdogIntervalMs);
  timer.unref?.();
  app.addHook("onClose", async () => {
    clearInterval(timer);
  });
  app.log.info({ intervalMs: config.watchdogIntervalMs }, "brick watchdog started");
}

export function __resetWatchdogForTests(): void {
  running = false;
}
