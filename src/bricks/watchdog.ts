import type { FastifyInstance } from "fastify";
import { getSqlite } from "../db/access.js";
import { getBrickHolders } from "./client.js";
import { withSpan } from "../observability/trace.js";
import type { AppConfig } from "../config.js";

export interface WatchdogResult {
  checked: boolean;
  match: boolean | null;
  action: "ok" | "revoke" | "unreachable" | "no-marketer" | "disabled";
}

/**
 * Compare the local marketer against Brique blue holder. Mismatch revokes
 * marketer (knight kept) and auto-closes the active campaign. Single-flight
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
      const local = sqlite
        .prepare(`SELECT id, brique_user_id FROM users WHERE is_marketer = 1 LIMIT 1`)
        .get() as { id: string; brique_user_id: number | null } | undefined;
      const now = Date.now();
      if (!local) {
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
