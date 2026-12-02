import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export interface ProbedMedia {
  w: number | null;
  h: number | null;
  frames: number;
  animated: boolean;
}

export function probeImage(buf: Buffer, mime: string): ProbedMedia {
  try {
    if (mime === "image/png") {
      if (buf.length < 24) return { w: null, h: null, frames: 1, animated: false };
      return {
        w: buf.readUInt32BE(16),
        h: buf.readUInt32BE(20),
        frames: 1,
        animated: false,
      };
    }
    if (mime === "image/gif") {
      if (buf.length < 10) return { w: null, h: null, frames: 1, animated: false };
      let frames = 0;
      for (let i = 0; i + 1 < buf.length; i++) {
        if (buf[i] === 0x21 && buf[i + 1] === 0xf9) frames++;
      }
      return {
        w: buf.readUInt16LE(6),
        h: buf.readUInt16LE(8),
        frames: Math.max(frames, 1),
        animated: frames > 1,
      };
    }
    if (mime === "image/jpeg") {
      let i = 2;
      while (i + 3 < buf.length) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2;
          continue;
        }
        if (marker === 0x01 || (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
          const len = buf.readUInt16BE(i + 2);
          i += 2 + len;
          continue;
        }
        // SOF markers
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8) {
          return {
            h: buf.readUInt16BE(i + 5),
            w: buf.readUInt16BE(i + 7),
            frames: 1,
            animated: false,
          };
        }
        const len = buf.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
      return { w: null, h: null, frames: 1, animated: false };
    }
    if (mime === "image/webp") {
      if (buf.length < 16) return { w: null, h: null, frames: 1, animated: false };
      const fourCc = buf.toString("ascii", 12, 16);
      if (fourCc === "VP8 ") {
        if (buf.length < 30) return { w: null, h: null, frames: 1, animated: false };
        const w = buf.readUInt16LE(26) & 0x3fff;
        const h = buf.readUInt16LE(28) & 0x3fff;
        return { w, h, frames: 1, animated: false };
      }
      if (fourCc === "VP8L") {
        if (buf.length < 25) return { w: null, h: null, frames: 1, animated: false };
        const b0 = buf[21];
        const b1 = buf[22];
        const b2 = buf[23];
        const b3 = buf[24];
        const w = 1 + (((b1 & 0x3f) << 8) | b0);
        const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        return { w, h, frames: 1, animated: false };
      }
      if (fourCc === "VP8X") {
        if (buf.length < 30) return { w: null, h: null, frames: 1, animated: false };
        const flags = buf[20];
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { w, h, frames: 1, animated: Boolean(flags & 0x02) };
      }
      return { w: null, h: null, frames: 1, animated: false };
    }
  } catch {
    // best-effort only
  }
  return { w: null, h: null, frames: 1, animated: false };
}

/** Best-effort privacy strip: drop JPEG APP1-Exif and PNG eXIF chunks. */
export function stripMetadata(buf: Buffer, mime: string): Buffer {
  try {
    if (mime === "image/jpeg" && buf[0] === 0xff && buf[1] === 0xd8) {
      const parts: Buffer[] = [buf.subarray(0, 2)];
      let i = 2;
      while (i + 3 < buf.length) {
        if (buf[i] !== 0xff) {
          parts.push(buf.subarray(i));
          break;
        }
        const marker = buf[i + 1];
        if (marker === 0xd9) {
          parts.push(buf.subarray(i));
          break;
        }
        if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
          parts.push(buf.subarray(i, i + 2));
          i += 2;
          continue;
        }
        const len = buf.readUInt16BE(i + 2);
        const seg = buf.subarray(i, i + 2 + len);
        const isExif =
          marker === 0xe1 &&
          len > 6 &&
          seg.subarray(4, 10).toString("ascii") === "Exif\0\0".slice(0, 6);
        if (!isExif) parts.push(seg);
        i += 2 + len;
      }
      return Buffer.concat(parts);
    }
    if (
      mime === "image/png" &&
      buf.length > 8 &&
      buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    ) {
      const parts: Buffer[] = [buf.subarray(0, 8)];
      let i = 8;
      while (i + 8 <= buf.length) {
        const len = buf.readUInt32BE(i);
        const type = buf.toString("ascii", i + 4, i + 8);
        const end = i + 12 + len;
        if (end > buf.length) {
          parts.push(buf.subarray(i));
          break;
        }
        if (type !== "eXIF") parts.push(buf.subarray(i, end));
        i = end;
        if (type === "IEND") break;
      }
      return Buffer.concat(parts);
    }
  } catch {
    return buf;
  }
  return buf;
}

export interface SavedMedia {
  file: string;
  bytes: number;
  probed: ProbedMedia;
}

export function saveBannerUpload(mediaDir: string, data: Buffer, mime: string): SavedMedia {
  const dir = path.resolve(mediaDir);
  fs.mkdirSync(dir, { recursive: true });
  const ext = MIME_TO_EXT[mime] ?? "bin";
  const file = `${randomUUID()}.${ext}`;
  const probed = probeImage(data, mime);
  const clean = stripMetadata(data, mime);
  fs.writeFileSync(path.join(dir, file), clean);
  return { file, bytes: clean.length, probed };
}

export function mediaFilePath(mediaDir: string, file: string): string | null {
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/.test(file)) return null;
  // Resolve first: the default media dir is relative to the process CWD
  // (e.g. ./data/ads), and a relative join would never match the absolute
  // prefix check below — which 404d every stored banner.
  const dir = path.resolve(mediaDir);
  const full = path.join(dir, file);
  if (!full.startsWith(dir + path.sep)) return null;
  return full;
}
