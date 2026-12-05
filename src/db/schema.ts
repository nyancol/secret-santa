import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

/**
 * Drizzle mirror of the SQLite DDL in db/index.ts MIGRATIONS (the source of
 * truth for tables, composite PKs/FKs and CHECKs). Keep both in sync when
 * adding migrations: raw `sqlite` handles DDL + complex joins/transactions,
 * drizzle `db` is the typed wrapper for simple CRUD (users).
 */

export const users = sqliteTable("users", {
  id: text("id").primaryKey(), // local user id (uuid)
  sub: text("sub").notNull().unique(), // OIDC subject
  displayName: text("display_name"),
  // Email address from the OIDC `email` claim (null when the provider
  // withholds it). Used for publish notifications; never exposed in the
  // public user directory.
  email: text("email"),
  isKnight: integer("is_knight").notNull().default(0),
  isMarketer: integer("is_marketer").notNull().default(0),
  brickHold: text("brick_hold"),
  brickSync: text("brick_sync").notNull().default("ok"),
  briqueUserId: integer("brique_user_id"),
  briqueTransferId: text("brique_transfer_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export type UserRow = typeof users.$inferSelect;

export const events = sqliteTable(
  "events",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    signupDeadline: text("signup_deadline"),
    drawDate: text("draw_date"),
    giftDate: text("gift_date"),
    budgetAmount: real("budget_amount").notNull(),
    budgetCurrency: text("budget_currency").notNull(),
    organiserId: text("organiser_id")
      .notNull()
      .references(() => users.id),
    status: text("status").notNull().default("draft"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  () => [check("events_status_check", sql`status IN ('draft','drawn')`)],
);

export type EventRow = typeof events.$inferSelect;

export const eventParticipants = sqliteTable(
  "event_participants",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

export const eventExclusions = sqliteTable(
  "event_exclusions",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    giverId: text("giver_id").notNull(),
    recipientId: text("recipient_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.giverId, t.recipientId] }),
    check("exclusions_no_self", sql`giver_id != recipient_id`),
    foreignKey({
      columns: [t.eventId, t.giverId],
      foreignColumns: [eventParticipants.eventId, eventParticipants.userId],
      name: "exclusions_giver_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.eventId, t.recipientId],
      foreignColumns: [eventParticipants.eventId, eventParticipants.userId],
      name: "exclusions_recipient_fk",
    }).onDelete("cascade"),
  ],
);

export const eventAssignments = sqliteTable(
  "event_assignments",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    giverId: text("giver_id").notNull(),
    recipientId: text("recipient_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.giverId] }),
    unique("assignments_recipient_unique").on(t.eventId, t.recipientId),
    check("assignments_no_self", sql`giver_id != recipient_id`),
    foreignKey({
      columns: [t.eventId, t.giverId],
      foreignColumns: [eventParticipants.eventId, eventParticipants.userId],
      name: "assignments_giver_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.eventId, t.recipientId],
      foreignColumns: [eventParticipants.eventId, eventParticipants.userId],
      name: "assignments_recipient_fk",
    }).onDelete("cascade"),
  ],
);

export const participantProfiles = sqliteTable(
  "participant_profiles",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    recipientName: text("recipient_name"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    postalCode: text("postal_code"),
    country: text("country"),
    phone: text("phone"),
    notes: text("notes"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    foreignKey({
      columns: [t.eventId, t.userId],
      foreignColumns: [eventParticipants.eventId, eventParticipants.userId],
      name: "profiles_participant_fk",
    }).onDelete("cascade"),
  ],
);

export const wishlistItems = sqliteTable(
  "wishlist_items",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    label: text("label").notNull(),
    url: text("url"),
    priceHint: text("price_hint"),
    priority: integer("priority"),
    position: integer("position").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.eventId, t.userId],
      foreignColumns: [eventParticipants.eventId, eventParticipants.userId],
      name: "wishlist_owner_fk",
    }).onDelete("cascade"),
  ],
);

export type WishlistItemRow = typeof wishlistItems.$inferSelect;

// --- sponsored wishlist pick (mirror of MIGRATIONS v5) ---

export const sponsoredItems = sqliteTable("sponsored_items", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  campaignId: text("campaign_id"),
  label: text("label").notNull(),
  url: text("url"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export type SponsoredItemRow = typeof sponsoredItems.$inferSelect;

// --- sponsored-prank-ads banner v1 (mirror of MIGRATIONS v4) ---

export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("draft"),
  brickHold: text("brick_hold"),
  briqueTransferId: text("brique_transfer_id"),
  rejectReason: text("reject_reason"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export type CampaignRow = typeof campaigns.$inferSelect;

export const adLibrary = sqliteTable("ad_library", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  format: text("format").notNull().default("banner-1200x120"),
  mediaUrl: text("media_url").notNull(),
  mediaMime: text("media_mime"),
  mediaW: integer("media_w"),
  mediaH: integer("media_h"),
  mediaAlt: text("media_alt").notNull(),
  linkUrl: text("link_url"),
  createdAt: integer("created_at").notNull(),
});

export type LibraryItemRow = typeof adLibrary.$inferSelect;

export const campaignSlots = sqliteTable("campaign_slots", {
  campaignId: text("campaign_id").notNull(),
  placement: text("placement").notNull().default("top-header"),
  libraryId: text("library_id").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const eventNotifications = sqliteTable(
  "event_notifications",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    type: text("type").notNull().default("publish"),
    status: text("status").notNull(),
    recipientEmail: text("recipient_email"),
    createdAt: integer("created_at").notNull(),
  },
  () => [check("notifications_status_check", sql`status IN ('sent','skipped','failed')`)],
);

export type EventNotificationRow = typeof eventNotifications.$inferSelect;
