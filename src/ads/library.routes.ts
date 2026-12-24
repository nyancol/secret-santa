import type { FastifyInstance } from "fastify";
import multipart from "@fastify/multipart";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { getSqlite } from "../db/access.js";
import { rateLimitPresets } from "../security.js";
import { ALLOWED_BANNER_MIMES, BANNER_FORMAT, isHttpsUrl, validateAlt } from "./shapes.js";
import { marketerRequired } from "./guards.js";
import { mediaFilePath, saveBannerUpload } from "./media.js";
import type { AppConfig } from "../config.js";

const MIME_SET = new Set<string>(ALLOWED_BANNER_MIMES as readonly string[]);

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

function toItemJson(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    ownerId: row.owner_id,
    format: row.format,
    mediaUrl: row.media_url,
    mediaMime: row.media_mime ?? null,
    mediaW: row.media_w ?? null,
    mediaH: row.media_h ?? null,
    mediaAlt: row.media_alt,
    linkUrl: row.link_url ?? null,
    createdAt: row.created_at,
  };
}

export function registerLibraryRoutes(app: FastifyInstance, config: AppConfig): void {
  // Shared multipart limit must accommodate both ads (config.adsMaxMediaMb)
  // and gift-receipt photos (5 MB); each route enforces its own max manually.
  void app.register(multipart, {
    limits: { fileSize: Math.max(config.adsMaxMediaMb * 1024 * 1024, 5 * 1024 * 1024), files: 1 },
  });

  // ── Serve stored banner files (public, immutable) ──
  app.get("/ads-media/:file", async (req, reply) => {
    const { file } = req.params as { file: string };
    const full = mediaFilePath(config.adsMediaDir, file);
    if (!full || !fs.existsSync(full)) {
      return reply.code(404).send({ error: "not_found" });
    }
    const ext = file.split(".").pop()!.toLowerCase();
    reply.header("Content-Type", CONTENT_TYPES[ext] ?? "application/octet-stream");
    reply.header("Cache-Control", "public, max-age=31536000, immutable");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Content-Disposition", "inline");
    return reply.send(fs.createReadStream(full));
  });

  // ── Upload to library (marketer, multipart) ──
  app.post("/api/v1/library", { config: rateLimitPresets.feedback }, async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    let format = "banner-1200x120";
    let alt = "";
    let linkUrl: string | null = null;
    let fileBuf: Buffer | null = null;
    let fileMime = "";
    try {
      for await (const part of req.parts()) {
        if (part.type === "file") {
          fileMime = part.mimetype;
          const chunks: Buffer[] = [];
          for await (const chunk of part.file) chunks.push(chunk as Buffer);
          fileBuf = Buffer.concat(chunks);
        } else {
          const value = typeof part.value === "string" ? part.value : "";
          if (part.fieldname === "format") format = value;
          if (part.fieldname === "alt") alt = value;
          if (part.fieldname === "linkUrl") linkUrl = value.trim() || null;
        }
      }
    } catch {
      const contentLength = Number(req.headers["content-length"] ?? 0);
      if (contentLength > config.adsMaxMediaMb * 1024 * 1024) {
        return reply.code(422).send({
          error: "validation_error",
          details: { reason: "file_too_large", maxMb: config.adsMaxMediaMb },
        });
      }
      return reply.code(422).send({ error: "validation_error", details: "multipart_failed" });
    }
    if (format !== BANNER_FORMAT) {
      return reply.code(422).send({ error: "wrong_shape" });
    }
    if (!fileBuf || fileBuf.length === 0) {
      return reply.code(422).send({ error: "validation_error", details: "missing_file" });
    }
    const altErr = validateAlt(alt);
    if (altErr) {
      return reply.code(422).send({ error: "validation_error", details: "bad_alt" });
    }
    if (!MIME_SET.has(fileMime)) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "unsupported_type", mime: fileMime },
      });
    }
    if (fileBuf.length > config.adsMaxMediaMb * 1024 * 1024) {
      return reply.code(422).send({
        error: "validation_error",
        details: { reason: "file_too_large", maxMb: config.adsMaxMediaMb },
      });
    }
    if (linkUrl !== null && !isHttpsUrl(linkUrl)) {
      return reply.code(422).send({ error: "validation_error", details: "bad_url" });
    }
    const saved = saveBannerUpload(config.adsMediaDir, fileBuf, fileMime);
    const id = randomUUID();
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO ad_library (id, owner_id, format, media_url, media_mime, media_w, media_h, media_alt, link_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        u.id,
        BANNER_FORMAT,
        `/ads-media/${saved.file}`,
        fileMime,
        saved.probed.w,
        saved.probed.h,
        alt.trim(),
        linkUrl,
        now,
      );
    const row = sqlite.prepare(`SELECT * FROM ad_library WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return reply.code(201).send(toItemJson(row));
  });

  // ── List own library ──
  app.get("/api/v1/library", async (req) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const rows = sqlite
      .prepare(`SELECT * FROM ad_library WHERE owner_id = ? ORDER BY created_at DESC`)
      .all(u.id) as Record<string, unknown>[];
    return { items: rows.map(toItemJson) };
  });

  // ── Update item (alt/link, optional re-upload) ──
  app.put("/api/v1/library/:id", async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const { id } = req.params as { id: string };
    const row = sqlite.prepare(`SELECT * FROM ad_library WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    if (row.owner_id !== u.id) return reply.code(403).send({ error: "forbidden" });
    const body = (req.body ?? {}) as { alt?: string; linkUrl?: string | null };
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (body.alt !== undefined) {
      const err = validateAlt(body.alt);
      if (err) return reply.code(422).send({ error: "validation_error" });
      sets.push("media_alt = ?");
      vals.push((body.alt as string).trim());
    }
    if (body.linkUrl !== undefined) {
      const v = body.linkUrl ? String(body.linkUrl).trim() || null : null;
      if (v !== null && !isHttpsUrl(v)) return reply.code(422).send({ error: "validation_error" });
      sets.push("link_url = ?");
      vals.push(v);
    }
    if (sets.length === 0) return toItemJson(row);
    sqlite.prepare(`UPDATE ad_library SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    const updated = sqlite.prepare(`SELECT * FROM ad_library WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return toItemJson(updated);
  });

  // ── Delete item (409 when assigned) ──
  app.delete("/api/v1/library/:id", async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const { id } = req.params as { id: string };
    const row = sqlite.prepare(`SELECT * FROM ad_library WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: "not_found" });
    if (row.owner_id !== u.id) return reply.code(403).send({ error: "forbidden" });
    const used = sqlite
      .prepare(`SELECT 1 FROM campaign_slots WHERE library_id = ? LIMIT 1`)
      .get(id);
    if (used) return reply.code(409).send({ error: "assigned" });
    const file = String(row.media_url).split("/").pop() ?? "";
    sqlite.prepare(`DELETE FROM ad_library WHERE id = ?`).run(id);
    if (file) {
      const full = mediaFilePath(config.adsMediaDir, file);
      if (full) fs.promises.unlink(full).catch(() => undefined);
    }
    return { id, removed: true };
  });

  // ── Slot assignment (swap live banner, no campaign restart) ──
  app.put("/api/v1/campaigns/:id/slots/:placement", async (req, reply) => {
    const sqlite = getSqlite(app);
    const u = marketerRequired(sqlite, req);
    const { id, placement } = req.params as { id: string; placement: string };
    if (placement !== "top-header") return reply.code(422).send({ error: "wrong_shape" });
    const body = (req.body ?? {}) as { libraryItemId?: string };
    if (typeof body.libraryItemId !== "string" || body.libraryItemId === "") {
      return reply.code(422).send({ error: "validation_error" });
    }
    const camp = sqlite.prepare(`SELECT * FROM campaigns WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!camp) return reply.code(404).send({ error: "not_found" });
    if (camp.owner_id !== u.id) return reply.code(403).send({ error: "forbidden" });
    if (camp.status === "closed") return reply.code(409).send({ error: "bad_state" });
    const item = sqlite.prepare(`SELECT * FROM ad_library WHERE id = ?`).get(body.libraryItemId) as
      Record<string, unknown> | undefined;
    if (!item) return reply.code(404).send({ error: "not_found" });
    if (item.owner_id !== u.id) return reply.code(403).send({ error: "forbidden" });
    if (item.format !== "banner-1200x120") {
      return reply.code(422).send({ error: "wrong_shape" });
    }
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO campaign_slots (campaign_id, placement, library_id, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(campaign_id, placement) DO UPDATE SET library_id = excluded.library_id, updated_at = excluded.updated_at`,
      )
      .run(id, "top-header", body.libraryItemId, now);
    return {
      campaignId: id,
      placement: "top-header",
      libraryItemId: body.libraryItemId,
      updatedAt: now,
    };
  });
}
