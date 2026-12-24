/** Gift-receipt photo storage helpers (separate dir from ads media). */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { MIME_TO_EXT, stripMetadata } from "../ads/media.js";

export const GIFT_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const GIFT_PHOTO_MAX_COUNT = 5;
export const GIFT_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type GiftPhotoMime = (typeof GIFT_PHOTO_MIMES)[number];

/** Content-sniff allowed image types from magic bytes (never trust the client mime). */
export function sniffImageMime(buf: Buffer): GiftPhotoMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function saveReceiptPhoto(
  mediaDir: string,
  data: Buffer,
  mime: GiftPhotoMime,
): { file: string; bytes: number } {
  const dir = path.resolve(mediaDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = `${randomUUID()}.${MIME_TO_EXT[mime] ?? "bin"}`;
  const clean = stripMetadata(data, mime);
  fs.writeFileSync(path.join(dir, file), clean);
  return { file, bytes: clean.length };
}

export function receiptMediaFilePath(mediaDir: string, file: string): string | null {
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp)$/.test(file)) return null;
  const dir = path.resolve(mediaDir);
  const full = path.join(dir, file);
  if (!full.startsWith(dir + path.sep)) return null;
  return full;
}

/** Best-effort unlink for stored receipt photos; missing files are ignored. */
export async function unlinkReceiptFiles(mediaDir: string, files: string[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      const full = receiptMediaFilePath(mediaDir, file);
      if (!full) return;
      try {
        await fs.promises.unlink(full);
      } catch {
        /* missing file or I/O error: DB rows are already gone */
      }
    }),
  );
}
