import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export const MIGRATIONS = [
  {
    version: 1,
    name: "init users",
    sql: `
      CREATE TABLE IF NOT EXISTS __migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        sub TEXT NOT NULL UNIQUE,
        display_name TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: "santa events",
    sql: `
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        signup_deadline TEXT,
        draw_date TEXT,
        gift_date TEXT,
        budget_amount REAL NOT NULL,
        budget_currency TEXT NOT NULL,
        organiser_id TEXT NOT NULL REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','drawn')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_organiser ON events(organiser_id);
      CREATE TABLE IF NOT EXISTS event_participants (
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_participants_user ON event_participants(user_id);
      CREATE TABLE IF NOT EXISTS event_exclusions (
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        giver_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, giver_id, recipient_id),
        CHECK (giver_id != recipient_id),
        FOREIGN KEY (event_id, giver_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE,
        FOREIGN KEY (event_id, recipient_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS event_assignments (
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        giver_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, giver_id),
        UNIQUE (event_id, recipient_id),
        CHECK (giver_id != recipient_id),
        FOREIGN KEY (event_id, giver_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE,
        FOREIGN KEY (event_id, recipient_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS participant_profiles (
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        recipient_name TEXT,
        address_line1 TEXT,
        address_line2 TEXT,
        city TEXT,
        postal_code TEXT,
        country TEXT,
        phone TEXT,
        notes TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, user_id),
        FOREIGN KEY (event_id, user_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS wishlist_items (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        label TEXT NOT NULL,
        url TEXT,
        price_hint TEXT,
        priority INTEGER,
        position INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (event_id, user_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wishlist_owner ON wishlist_items(event_id, user_id, position);
    `,
  },
  {
    version: 3,
    name: "email notifications",
    sql: `
      ALTER TABLE users ADD COLUMN email TEXT;
      CREATE TABLE IF NOT EXISTS event_notifications (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'publish',
        status TEXT NOT NULL CHECK (status IN ('sent','skipped','failed')),
        recipient_email TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_event ON event_notifications(event_id);
    `,
  },
  {
    version: 4,
    name: "sponsored-prank-ads banner v1",
    sql: `
      ALTER TABLE users ADD COLUMN is_knight INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN is_marketer INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN brick_hold TEXT;
      ALTER TABLE users ADD COLUMN brick_sync TEXT NOT NULL DEFAULT 'ok';
      ALTER TABLE users ADD COLUMN brique_user_id INTEGER;
      ALTER TABLE users ADD COLUMN brique_transfer_id TEXT;
      CREATE TABLE IF NOT EXISTS campaigns (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_shame','active','closed')),
        brick_hold TEXT,
        brique_transfer_id TEXT,
        reject_reason TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_campaign ON campaigns(status) WHERE status = 'active';
      CREATE INDEX IF NOT EXISTS idx_campaigns_owner ON campaigns(owner_id);
      CREATE TABLE IF NOT EXISTS ad_library (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        format TEXT NOT NULL DEFAULT 'banner-1200x120' CHECK (format IN ('banner-1200x120')),
        media_url TEXT NOT NULL,
        media_mime TEXT,
        media_w INTEGER,
        media_h INTEGER,
        media_alt TEXT NOT NULL,
        link_url TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_library_owner ON ad_library(owner_id);
      CREATE TABLE IF NOT EXISTS campaign_slots (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        placement TEXT NOT NULL DEFAULT 'top-header',
        library_id TEXT NOT NULL REFERENCES ad_library(id),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, placement)
      );
      CREATE TABLE IF NOT EXISTS ad_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
        library_id TEXT REFERENCES ad_library(id) ON DELETE SET NULL,
        placement TEXT NOT NULL DEFAULT 'top-header',
        kind TEXT NOT NULL CHECK (kind IN ('impression','click','dismiss','brick_hold','brick_release')),
        viewer_hash TEXT,
        view_token TEXT,
        day TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS ad_events_viewtoken_kind ON ad_events(view_token, kind) WHERE view_token IS NOT NULL;
      CREATE INDEX IF NOT EXISTS ad_events_campaign_day ON ad_events(campaign_id, day, kind);
      CREATE TABLE IF NOT EXISTS marketer_checks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        checked_at INTEGER NOT NULL,
        blue_holder_brique_id INTEGER,
        match INTEGER NOT NULL,
        action TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 5,
    name: "sponsored wishlist pick",
    sql: `
      CREATE TABLE IF NOT EXISTS sponsored_items (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        url TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_pick_per_campaign ON sponsored_items(campaign_id) WHERE campaign_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_sponsored_owner ON sponsored_items(owner_id);
      ALTER TABLE wishlist_items ADD COLUMN sponsored_id TEXT REFERENCES sponsored_items(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_wishlist_sponsored ON wishlist_items(sponsored_id);
    `,
  },
  {
    version: 6,
    name: "pocketid profile avatars",
    sql: `
      ALTER TABLE users ADD COLUMN avatar_url TEXT;
    `,
  },
  {
    version: 7,
    name: "gift receipts",
    sql: `
      CREATE TABLE IF NOT EXISTS gift_receipts (
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        received_at INTEGER NOT NULL,
        message TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, user_id),
        FOREIGN KEY (event_id, user_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS gift_receipt_photos (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (event_id, user_id) REFERENCES gift_receipts(event_id, user_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_gift_receipt_photos_receipt
        ON gift_receipt_photos(event_id, user_id, position);
    `,
  },
];

export interface DbHandle {
  /** Raw connection: DDL owner + complex joins/transactions (events, profiles). */
  sqlite: Database.Database;
  /** Typed drizzle wrapper for simple CRUD (users). DDL lives in MIGRATIONS. */
  db: BetterSQLite3Database;
}

export function openDb(databasePath: string): DbHandle {
  const dir = path.dirname(databasePath);
  if (dir && dir !== "." && dir !== "/") fs.mkdirSync(dir, { recursive: true });
  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return { sqlite, db: drizzle(sqlite) };
}

export function runMigrations(sqlite: Database.Database): void {
  sqlite.exec(
    `CREATE TABLE IF NOT EXISTS __migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);`,
  );
  const applied = new Set(
    sqlite
      .prepare(`SELECT version FROM __migrations`)
      .all()
      .map((r) => (r as { version: number }).version),
  );
  const insert = sqlite.prepare(`INSERT INTO __migrations (version, applied_at) VALUES (?, ?)`);
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    const txn = sqlite.transaction(() => {
      sqlite.exec(m.sql);
      insert.run(m.version, Date.now());
    });
    txn();
  }
}

export function dbHealth(sqlite: Database.Database): "ok" | "error" {
  try {
    sqlite.prepare(`SELECT 1`).get();
    return "ok";
  } catch {
    return "error";
  }
}
