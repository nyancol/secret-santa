import { metrics } from "@opentelemetry/api";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyInstance } from "fastify";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config.js";

/** Audio extensions the playlist will list and stream. */
const CONTENT_TYPES = new Map<string, string>([
  [".mp3", "audio/mpeg"],
  [".m4a", "audio/mp4"],
  [".ogg", "audio/ogg"],
  [".wav", "audio/wav"],
  [".opus", "audio/opus"],
]);

/** Stream ids are server-generated slugs; anything else is rejected as 422. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

// Low-cardinality counters (no track names, no user ids). When no OTLP
// endpoint is configured the SDK is dark and these are no-ops.
const meter = metrics.getMeter("secret-santa");
const playlistLists = meter.createCounter("santa.music.playlist.list", {
  description: "Christmas playlist listing requests",
});
const streamStarts = meter.createCounter("santa.music.stream.start", {
  description: "Christmas playlist track stream starts",
});

export interface ChristmasRouteDeps {
  config: AppConfig;
}

interface TrackEntry {
  id: string;
  title: string;
  normalFile: string;
  metalFile: string | null;
}

function slugify(stem: string): string {
  const slug = stem
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return slug.slice(0, 128) || "track";
}

function titleOf(stem: string): string {
  return stem.replace(/[_-]+/g, " ").trim() || stem;
}

async function readDirSafe(dir: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dir);
    return names.filter((n) => CONTENT_TYPES.has(path.extname(n).toLowerCase()));
  } catch (err) {
    // Only a genuinely missing directory reads as "empty playlist".
    // Anything else (EACCES, ENOTDIR, …) is a misconfiguration: surface it
    // as a 500 via the callers instead of hiding the toggle with no signal.
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw err;
  }
}

/** Scan PLAYLIST_DIR/{normal,metal}; pair metal counterparts by exact filename. */
export async function scanPlaylist(playlistDir: string): Promise<TrackEntry[]> {
  const [normal, metalFiles] = await Promise.all([
    readDirSafe(path.join(playlistDir, "normal")),
    readDirSafe(path.join(playlistDir, "metal")),
  ]);
  const metal = new Set(metalFiles);
  const seen = new Set<string>();
  const tracks: TrackEntry[] = [];
  for (const file of normal.sort()) {
    const stem = path.basename(file, path.extname(file));
    // Leave room for the -N dedup suffix inside the id budget, which must
    // stay within Fastify's default maxParamLength (100) so every listed
    // id actually routes to the stream endpoints.
    const base = slugify(stem).slice(0, 92);
    let id = base;
    for (let i = 2; seen.has(id); i += 1) id = `${base}-${i}`.slice(0, 100);
    seen.add(id);
    tracks.push({
      id,
      title: titleOf(stem),
      normalFile: file,
      metalFile: metal.has(file) ? file : null,
    });
  }
  return tracks;
}

const STREAM_BASE = "/api/v1/playlist/stream";

function streamUrl(id: string, metal: boolean): string {
  return metal ? `${STREAM_BASE}/${id}/metal` : `${STREAM_BASE}/${id}`;
}

async function resolveFile(
  playlistDir: string,
  id: string,
  metal: boolean,
): Promise<{ filePath: string } | null> {
  const tracks = await scanPlaylist(playlistDir);
  const track = tracks.find((t) => t.id === id);
  if (!track) return null;
  const file = metal ? track.metalFile : track.normalFile;
  if (!file) return null;
  const subdir = metal ? "metal" : "normal";
  return { filePath: path.join(playlistDir, subdir, file) };
}

export function registerChristmasRoutes(app: FastifyInstance, deps: ChristmasRouteDeps): void {
  const { config } = deps;

  app.get("/api/v1/playlist", async (_req, reply) => {
    try {
      const tracks = await scanPlaylist(config.playlistDir);
      playlistLists.add(1, { outcome: "ok" });
      return reply.send({
        tracks: tracks.map((t) => ({
          id: t.id,
          title: t.title,
          streamUrl: streamUrl(t.id, false),
          ...(t.metalFile ? { metalStreamUrl: streamUrl(t.id, true) } : {}),
        })),
      });
    } catch (err) {
      app.log.error({ err }, "playlist scan failed");
      playlistLists.add(1, { outcome: "error" });
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  async function streamHandler(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
    metal: boolean,
  ): Promise<unknown> {
    const id = req.params?.id ?? "";
    const variant = metal ? "metal" : "normal";
    if (!ID_PATTERN.test(id)) {
      streamStarts.add(1, { variant, outcome: "validation_error" });
      return reply.code(422).send({ error: "validation_error" });
    }
    let resolved: { filePath: string } | null;
    try {
      resolved = await resolveFile(config.playlistDir, id, metal);
    } catch (err) {
      app.log.error({ err }, "playlist resolve failed");
      streamStarts.add(1, { variant, outcome: "error" });
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!resolved) {
      streamStarts.add(1, { variant, outcome: "not_found" });
      return reply.code(404).send({ error: "not_found" });
    }
    let size: number;
    try {
      size = (await fs.stat(resolved.filePath)).size;
    } catch (err) {
      app.log.error({ err }, "playlist file stat failed");
      streamStarts.add(1, { variant, outcome: "error" });
      return reply.code(500).send({ error: "internal_error" });
    }
    const contentType =
      CONTENT_TYPES.get(path.extname(resolved.filePath).toLowerCase()) ??
      "application/octet-stream";
    const rangeHeader = req.headers?.range;
    const range = Array.isArray(rangeHeader) ? rangeHeader[0] : rangeHeader;
    const match = typeof range === "string" ? /^bytes=(\d+)-(\d*)$/.exec(range.trim()) : null;
    streamStarts.add(1, { variant, outcome: "ok" });
    if (!match) {
      reply.header("Content-Type", contentType);
      reply.header("Content-Length", size);
      reply.header("Accept-Ranges", "bytes");
      // Binary audio bytes with an explicit audio/* Content-Type; the path is
      // server-resolved from an allowlisted scan, never user input.
      return reply.send(createReadStream(resolved.filePath)); // nosemgrep: javascript.express.security.audit.xss.direct-response-write.direct-response-write
    }
    const start = Number(match[1]);
    const rawEnd = match[2] === "" ? size - 1 : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(rawEnd) || start >= size) {
      reply.header("Content-Range", `bytes */${size}`);
      return reply.code(416).send({ error: "range_not_satisfiable" });
    }
    const from = Math.min(start, rawEnd);
    const to = Math.min(Math.max(start, rawEnd), size - 1);
    reply.code(206);
    reply.header("Content-Type", contentType);
    reply.header("Content-Length", to - from + 1);
    reply.header("Accept-Ranges", "bytes");
    reply.header("Content-Range", `bytes ${from}-${to}/${size}`);
    // Binary audio bytes with an explicit audio/* Content-Type; the path is
    // server-resolved from an allowlisted scan, never user input.
    return reply.send(createReadStream(resolved.filePath, { start: from, end: to })); // nosemgrep: javascript.express.security.audit.xss.direct-response-write.direct-response-write
  }

  app.get(`${STREAM_BASE}/:id`, async (req, reply) =>
    streamHandler(req as FastifyRequest<{ Params: { id: string } }>, reply, false),
  );
  app.get(`${STREAM_BASE}/:id/metal`, async (req, reply) =>
    streamHandler(req as FastifyRequest<{ Params: { id: string } }>, reply, true),
  );
}
