import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { getEvent, requireMember } from "../events/authz.js";
import type { SantaDb } from "../events/authz.js";
import { getSqlite, requireUserId } from "../db/access.js";
import type { AppConfig } from "../config.js";
import {
  GIFT_PHOTO_MAX_BYTES,
  GIFT_PHOTO_MAX_COUNT,
  receiptMediaFilePath,
  saveReceiptPhoto,
  sniffImageMime,
  unlinkReceiptFiles,
} from "./media.js";

const MESSAGE_MAX_CHARS = 500;

interface ReceiptRow {
  event_id: string;
  user_id: string;
  received_at: number;
  message: string | null;
  updated_at: number;
}

interface PhotoRow {
  id: string;
  event_id: string;
  user_id: string;
  filename: string;
  position: number;
  created_at: number;
}

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function photoUrl(eventId: string, userId: string, photoId: string): string {
  return `/api/v1/events/${encodeURIComponent(eventId)}/receipts/${encodeURIComponent(userId)}/photos/${encodeURIComponent(photoId)}`;
}

function toPhotoJson(eventId: string, userId: string, row: PhotoRow) {
  return {
    id: row.id,
    url: photoUrl(eventId, userId, row.id),
    position: row.position,
    createdAt: row.created_at,
  };
}

function receiptPhotos(sqlite: SantaDb, eventId: string, userId: string): PhotoRow[] {
  return sqlite
    .prepare(
      `SELECT * FROM gift_receipt_photos WHERE event_id = ? AND user_id = ? ORDER BY position, created_at`,
    )
    .all(eventId, userId) as unknown as PhotoRow[];
}

export function toReceiptJson(sqlite: SantaDb, row: ReceiptRow) {
  return {
    eventId: row.event_id,
    userId: row.user_id,
    receivedAt: row.received_at,
    message: row.message ?? null,
    updatedAt: row.updated_at,
    photos: receiptPhotos(sqlite, row.event_id, row.user_id).map((p) =>
      toPhotoJson(row.event_id, row.user_id, p),
    ),
  };
}

/** Collect stored filenames for an event (used when deleting the event). */
export function collectEventReceiptFiles(sqlite: SantaDb, eventId: string): string[] {
  const rows = sqlite
    .prepare(`SELECT filename FROM gift_receipt_photos WHERE event_id = ?`)
    .all(eventId) as unknown as { filename: string }[];
  return rows.map((r) => r.filename);
}

export function registerGiftReceiptRoutes(app: FastifyInstance, config: AppConfig): void {
  // ── Confirm own gift receipt ──
  app.post("/api/v1/events/:id/receipt", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    if (ev.status !== "drawn") return reply.code(409).send({ error: "not_drawn" });
    const existing = sqlite
      .prepare(`SELECT 1 FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
      .get(id, userId);
    if (existing) return reply.code(409).send({ error: "already_received" });
    const now = Date.now();
    try {
      sqlite
        .prepare(
          `INSERT INTO gift_receipts (event_id, user_id, received_at, message, updated_at) VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(id, userId, now, now);
    } catch {
      return reply.code(409).send({ error: "already_received" });
    }
    const row = sqlite
      .prepare(`SELECT * FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
      .get(id, userId) as ReceiptRow | undefined;
    if (!row) return reply.code(500).send({ error: "internal_error" });
    return reply.code(201).send(toReceiptJson(sqlite, row));
  });

  // ── Set/update/clear appreciation message ──
  app.patch("/api/v1/events/:id/receipt", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const row = sqlite
      .prepare(`SELECT * FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
      .get(id, userId) as ReceiptRow | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!("message" in body) || (body.message !== null && typeof body.message !== "string")) {
      return reply.code(422).send({ error: "validation_error", details: "bad_message" });
    }
    const raw = typeof body.message === "string" ? body.message.trim() : "";
    if (raw.length > MESSAGE_MAX_CHARS) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "message_too_long", max: MESSAGE_MAX_CHARS },
      });
    }
    const message = raw === "" ? null : raw;
    const now = Date.now();
    sqlite
      .prepare(
        `UPDATE gift_receipts SET message = ?, updated_at = ? WHERE event_id = ? AND user_id = ?`,
      )
      .run(message, now, id, userId);
    const updated = sqlite
      .prepare(`SELECT * FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
      .get(id, userId) as ReceiptRow;
    return toReceiptJson(sqlite, updated);
  });

  // ── Revert own gift receipt (deletes message + photos + files) ──
  app.delete("/api/v1/events/:id/receipt", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const row = sqlite
      .prepare(`SELECT 1 FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
      .get(id, userId);
    if (!row) return reply.code(404).send({ error: "not_found" });
    const files = receiptPhotos(sqlite, id, userId).map((p) => p.filename);
    sqlite.prepare(`DELETE FROM gift_receipts WHERE event_id = ? AND user_id = ?`).run(id, userId);
    await unlinkReceiptFiles(config.giftMediaDir, files);
    return { removed: true };
  });

  // ── Upload a receipt photo (multipart, JPEG/PNG/WebP <= 5 MB, max 5) ──
  app.post("/api/v1/events/:id/receipt/photos", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id } = req.params as { id: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const receipt = sqlite
      .prepare(`SELECT 1 FROM gift_receipts WHERE event_id = ? AND user_id = ?`)
      .get(id, userId);
    if (!receipt) return reply.code(404).send({ error: "not_found" });
    if (receiptPhotos(sqlite, id, userId).length >= GIFT_PHOTO_MAX_COUNT) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "photo_limit_reached", max: GIFT_PHOTO_MAX_COUNT },
      });
    }
    let fileBuf: Buffer | null = null;
    try {
      for await (const part of req.parts()) {
        if (part.type === "file") {
          const chunks: Buffer[] = [];
          for await (const chunk of part.file) chunks.push(chunk as Buffer);
          fileBuf = Buffer.concat(chunks);
        }
      }
    } catch {
      const contentLength = Number(req.headers["content-length"] ?? 0);
      if (contentLength > GIFT_PHOTO_MAX_BYTES) {
        return reply.code(422).send({
          error: "validation_error",
          details: { reason: "file_too_large", maxMb: 5 },
        });
      }
      return reply.code(422).send({ error: "validation_error", details: "multipart_failed" });
    }
    if (!fileBuf || fileBuf.length === 0) {
      return reply.code(422).send({ error: "validation_error", details: "missing_file" });
    }
    if (fileBuf.length > GIFT_PHOTO_MAX_BYTES) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "file_too_large", maxMb: 5 },
      });
    }
    const mime = sniffImageMime(fileBuf);
    if (!mime) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "unsupported_type" },
      });
    }
    const photos = receiptPhotos(sqlite, id, userId);
    if (photos.length >= GIFT_PHOTO_MAX_COUNT) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "photo_limit_reached", max: GIFT_PHOTO_MAX_COUNT },
      });
    }
    const saved = saveReceiptPhoto(config.giftMediaDir, fileBuf, mime);
    const photoId = randomUUID();
    const now = Date.now();
    const position = photos.length;
    sqlite
      .prepare(
        `INSERT INTO gift_receipt_photos (id, event_id, user_id, filename, position, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(photoId, id, userId, saved.file, position, now);
    const row = sqlite
      .prepare(`SELECT * FROM gift_receipt_photos WHERE id = ?`)
      .get(photoId) as PhotoRow;
    return reply.code(201).send(toPhotoJson(id, userId, row));
  });

  // ── Remove own receipt photo ──
  app.delete("/api/v1/events/:id/receipt/photos/:photoId", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const { id, photoId } = req.params as { id: string; photoId: string };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const row = sqlite
      .prepare(`SELECT * FROM gift_receipt_photos WHERE id = ? AND event_id = ?`)
      .get(photoId, id) as PhotoRow | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    if (row.user_id !== userId) return reply.code(403).send({ error: "forbidden" });
    sqlite.prepare(`DELETE FROM gift_receipt_photos WHERE id = ?`).run(photoId);
    await unlinkReceiptFiles(config.giftMediaDir, [row.filename]);
    return { removed: true };
  });

  // ── Member-gated receipt photo serving ──
  app.get("/api/v1/events/:id/receipts/:userId/photos/:photoId", async (req, reply) => {
    const sqlite = getSqlite(app);
    const userId = requireUserId(req);
    const {
      id,
      userId: ownerId,
      photoId,
    } = req.params as {
      id: string;
      userId: string;
      photoId: string;
    };
    const ev = getEvent(sqlite, id);
    if (!ev) return reply.code(404).send({ error: "not_found" });
    const check = requireMember(sqlite, id, userId);
    if (!check.ok) return reply.code(check.status).send({ error: check.error });
    const row = sqlite
      .prepare(`SELECT * FROM gift_receipt_photos WHERE id = ? AND event_id = ? AND user_id = ?`)
      .get(photoId, id, ownerId) as PhotoRow | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    const full = receiptMediaFilePath(config.giftMediaDir, row.filename);
    if (!full || !fs.existsSync(full)) {
      return reply.code(404).send({ error: "not_found" });
    }
    const ext = row.filename.split(".").pop()!.toLowerCase();
    reply.header("Content-Type", CONTENT_TYPES[ext] ?? "application/octet-stream");
    reply.header("Cache-Control", "private, max-age=3600");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Content-Disposition", "inline");
    // Binary image bytes with an explicit image/* Content-Type; the path is
    // server-resolved from a DB filename inside the receipt media dir.
    return reply.send(fs.createReadStream(full)); // nosemgrep: javascript.express.security.audit.xss.direct-response-write.direct-response-write
  });
}
