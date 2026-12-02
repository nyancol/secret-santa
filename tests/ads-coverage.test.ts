import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { probeImage, stripMetadata, saveBannerUpload, mediaFilePath } from "../src/ads/media.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32302",
    APP_ORIGIN: "http://localhost:32302",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    BRICK_ENABLED: "false",
    ...extra,
  } as NodeJS.ProcessEnv);
}

async function boot(extra: Record<string, string> = {}) {
  const { app } = await buildApp({
    config: testConfig({ DEV_LOGIN: "true", ...extra }),
    skipOidcDiscovery: true,
  });
  return app;
}

async function loginAs(app: any, name: string) {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: { user: name },
  });
  const setCookie = login.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
  const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
  return { cookie, id: me.json().id as string, me: me.json() };
}

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function jpegWithExif(): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const exifPayload = Buffer.concat([Buffer.from("Exif\0\0", "ascii"), Buffer.alloc(10, 0x01)]);
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(exifPayload.length + 2, 0);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), app1Len, exifPayload]);
  // Minimal SOF0: marker + len(8) + prec + h(2x2) + w(1x3)
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x11, 0x00]);
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, app1, sof, eoi]);
}

function webpVp8x(): Buffer {
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(20, 4);
  header.write("WEBP", 8, "ascii");
  const chunk = Buffer.alloc(18);
  chunk.write("VP8X", 0, "ascii");
  chunk.writeUInt32LE(10, 4);
  chunk[8] = 0x02; // animation flag
  chunk.writeUIntLE(0, 12, 3); // w-1 = 0
  chunk.writeUIntLE(0, 15, 3); // h-1 = 0
  return Buffer.concat([header, chunk]);
}

function gifWithFrames(n: number): Buffer {
  const head = Buffer.from("GIF89a", "ascii");
  const lsd = Buffer.from([0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00]);
  const gce = Buffer.from([0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const parts = [head, lsd];
  for (let i = 0; i < n; i++) parts.push(gce);
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

describe("ads media helpers", () => {
  it("probes PNG, GIF, JPEG and WebP dimensions", () => {
    const png = probeImage(PNG_1X1, "image/png");
    expect(png.w).toBe(1);
    expect(png.h).toBe(1);
    const gif = probeImage(gifWithFrames(2), "image/gif");
    expect(gif.animated).toBe(true);
    expect(gif.frames).toBe(2);
    const still = probeImage(gifWithFrames(0), "image/gif");
    expect(still.animated).toBe(false);
    const jpg = probeImage(jpegWithExif(), "image/jpeg");
    expect(jpg.w).toBe(3);
    expect(jpg.h).toBe(2);
    const webp = probeImage(webpVp8x(), "image/webp");
    expect(webp.w).toBe(1);
    expect(webp.h).toBe(1);
    expect(webp.animated).toBe(true);
    expect(probeImage(Buffer.alloc(3), "image/png").w).toBe(null);
  });

  it("strips JPEG Exif and PNG eXIF, keeps pixels decodable", () => {
    const stripped = stripMetadata(jpegWithExif(), "image/jpeg");
    expect(stripped.includes(Buffer.from("Exif", "ascii"))).toBe(false);
    expect(probeImage(stripped, "image/jpeg").w).toBe(3);
    const iend = PNG_1X1.lastIndexOf("IEND");
    const exif = Buffer.concat([
      PNG_1X1.subarray(0, iend - 4),
      Buffer.from([0, 0, 0, 4]),
      Buffer.from("eXIF", "ascii"),
      Buffer.from([1, 2, 3, 4]),
      Buffer.from([0, 0, 0, 0]),
      PNG_1X1.subarray(iend - 4),
    ]);
    const clean = stripMetadata(exif, "image/png");
    expect(clean.includes(Buffer.from("eXIF", "ascii"))).toBe(false);
    expect(probeImage(clean, "image/png").w).toBe(1);
  });

  it("resolves relative media dirs to absolute paths (regression: dev default)", async () => {
    const { mediaFilePath } = await import("../src/ads/media.js");
    const path = await import("node:path");
    const file = "6bd65ba7-b7bc-4f5b-bd4c-9b391d3b9033a.png";
    const resolved = mediaFilePath("data/ads", file);
    expect(resolved).not.toBe(null);
    expect(path.isAbsolute(resolved!)).toBe(true);
    expect(resolved!.endsWith(path.join("data", "ads", file))).toBe(true);
    expect(mediaFilePath("data/ads", "/abs.png")).toBe(null);
  });
});

describe("ads media file roundtrip", () => {
  it("saves banner uploads and rejects path traversal", async () => {
    const { saveBannerUpload, mediaFilePath } = await import("../src/ads/media.js");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "ads-media-"));
    const saved = saveBannerUpload(dir, PNG_1X1, "image/png");
    expect(saved.bytes).toBeGreaterThan(0);
    expect(saved.probed.w).toBe(1);
    const { existsSync } = await import("node:fs");
    expect(existsSync(join(dir, saved.file))).toBe(true);
    expect(mediaFilePath(dir, saved.file)).not.toBe(null);
    expect(mediaFilePath(dir, "../evil.png")).toBe(null);
    expect(mediaFilePath(dir, "/abs.png")).toBe(null);
  });
});

describe("bricks client over stub server", () => {
  async function stub() {
    const seen: string[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen.push(`${req.method} ${req.url}`);
        if (req.url === "/api/oidc/token") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: "stub-at", expires_in: 3600 }));
        } else if (req.url === "/api/bricks") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify([
              { color: "blue", holderId: 42, holderName: "Blue" },
              { color: "red", holderId: 7, holderName: "Red" },
            ]),
          );
        } else if (req.url === "/api/bricks/blue/seize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ transferId: 11, holderId: 42, holderName: "Blue" }));
        } else if (req.url === "/api/bricks/blue/transfer") {
          const parsed = JSON.parse(body || "{}");
          if (parsed.to !== 42) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "forbidden" }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ transferId: 12, holderId: 42, holderName: "Blue" }));
        } else {
          res.writeHead(404);
          res.end("{}");
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;
    return { server, port, seen };
  }

  it("fetches holders, seizes and transfers", async () => {
    const { server, port, seen } = await stub();
    try {
      const { getBrickHolders, transferBrick, seizeBlue, __clearBrickTokenCache } =
        await import("../src/bricks/client.js");
      __clearBrickTokenCache();
      const config = testConfig({
        BRICK_ENABLED: "true",
        BRICK_API_URL: `http://127.0.0.1:${port}`,
        OIDC_ISSUER: `http://127.0.0.1:${port}`,
        BRICK_CLIENT_ID: "x",
        BRICK_CLIENT_SECRET: "y",
        BRICK_API_RESOURCE: "https://brique.patates.club",
      });
      const holders = await getBrickHolders(config);
      expect(holders.blue?.holderId).toBe(42);
      const seized = await seizeBlue(config, "test");
      expect(seized.transferId).toBe(11);
      const moved = await transferBrick(config, "blue", 42, "test");
      expect(moved.transferId).toBe(12);
      await expect(transferBrick(config, "blue", 99, "test")).rejects.toThrow(
        /brick_transfer_failed/,
      );
      expect(seen.some((s) => s.includes("/api/bricks"))).toBe(true);
    } finally {
      server.close();
    }
  });

  it("watchdog confirms a matching holder and revokes on handoff", async () => {
    const { server, port } = await stub();
    try {
      const app = await boot();
      const { checkMarketerOnce, __resetWatchdogForTests } =
        await import("../src/bricks/watchdog.js");
      __resetWatchdogForTests();
      const login = await loginAs(app, "wdann");
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      sqlite
        .prepare(`UPDATE users SET is_knight = 1, brique_user_id = 42 WHERE id = ?`)
        .run(login.id);
      const req = await app.inject({
        method: "POST",
        url: "/api/v1/marketer/request",
        headers: { cookie: login.cookie },
        payload: { brickAttest: "I take the blue brick" },
      });
      expect(req.statusCode).toBe(200);
      const cfg = (over: Record<string, string> = {}) =>
        testConfig({
          BRICK_ENABLED: "true",
          BRICK_API_URL: `http://127.0.0.1:${port}`,
          OIDC_ISSUER: `http://127.0.0.1:${port}`,
          BRICK_CLIENT_ID: "x",
          BRICK_CLIENT_SECRET: "y",
          BRICK_API_RESOURCE: "https://brique.patates.club",
          ...over,
        });
      // holder 42 matches local marketer
      const ok = await checkMarketerOnce(app, cfg());
      expect(ok.action).toBe("ok");
      // handoff: point the stub at a holder the local user is not
      const { getBrickHolders } = await import("../src/bricks/client.js");
      void getBrickHolders;
      sqlite.prepare(`UPDATE users SET brique_user_id = 999 WHERE id = ?`).run(login.id);
      const revoked = await checkMarketerOnce(app, cfg());
      expect(revoked.action).toBe("revoke");
      const me = await app.inject({
        method: "GET",
        url: "/api/v1/marketer/me",
        headers: { cookie: login.cookie },
      });
      expect(me.json().isMarketer).toBe(false);
      await app.close();
    } finally {
      server.close();
    }
  });
});

describe("ads edges over HTTP", () => {
  it("401s serve when logged out and 404s unknown library clicks", async () => {
    const app = await boot();
    const anon = await app.inject({ method: "GET", url: "/api/v1/ads/serve?placement=top-header" });
    expect(anon.statusCode).toBe(401);
    const { cookie, id } = await loginAs(app, "edgeann");
    const sqlite = app.sqlite as import("better-sqlite3").Database;
    sqlite.prepare(`UPDATE users SET is_knight = 1, brique_user_id = 5 WHERE id = ?`).run(id);
    await app.inject({
      method: "POST",
      url: "/api/v1/marketer/request",
      headers: { cookie },
      payload: { brickAttest: "I take the blue brick" },
    });
    const click = await app.inject({
      method: "POST",
      url: "/api/v1/ads/nope/click",
      headers: { cookie },
      payload: { viewToken: "12345678" },
    });
    expect(click.statusCode).toBe(404);
    const dis = await app.inject({
      method: "POST",
      url: "/api/v1/ads/nope/dismiss",
      headers: { cookie },
      payload: { viewToken: "12345678" },
    });
    expect(dis.statusCode).toBe(404);
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    expect(me.json().isKnight).toBe(true);
    await app.close();
  });

  it("serves 204 with no campaign and updates library items", async () => {
    const app = await boot();
    const { cookie, id } = await loginAs(app, "libann");
    const sqlite = app.sqlite as import("better-sqlite3").Database;
    sqlite.prepare(`UPDATE users SET is_knight = 1, brique_user_id = 6 WHERE id = ?`).run(id);
    await app.inject({
      method: "POST",
      url: "/api/v1/marketer/request",
      headers: { cookie },
      payload: { brickAttest: "I take the blue brick" },
    });
    const empty = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    expect(empty.statusCode).toBe(204);
    const { body, contentType } = (() => {
      const boundary = "----t";
      const b = Buffer.concat([
        Buffer.from(
          `------t\r\nContent-Disposition: form-data; name="format"\r\n\r\nbanner-1200x120\r\n------t\r\nContent-Disposition: form-data; name="alt"\r\n\r\nold alt\r\n------t\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        PNG_1X1,
        Buffer.from(`\r\n------t--\r\n`),
      ]);
      void boundary;
      return { body: b, contentType: "multipart/form-data; boundary=----t" };
    })();
    const up = await app.inject({
      method: "POST",
      url: "/api/v1/library",
      headers: { cookie, "content-type": contentType },
      payload: body,
    });
    expect(up.statusCode).toBe(201);
    const lid = up.json().id as string;
    const put = await app.inject({
      method: "PUT",
      url: `/api/v1/library/${lid}`,
      headers: { cookie },
      payload: { alt: "new alt", linkUrl: "https://example.com/z" },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().mediaAlt).toBe("new alt");
    const badLink = await app.inject({
      method: "PUT",
      url: `/api/v1/library/${lid}`,
      headers: { cookie },
      payload: { linkUrl: "http://insecure.example.com" },
    });
    expect(badLink.statusCode).toBe(422);
    const list = await app.inject({
      method: "GET",
      url: "/api/v1/library",
      headers: { cookie },
    });
    expect(list.json().items).toHaveLength(1);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/library/${lid}`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(200);
    await app.close();
  });
});

describe("brique identity by OIDC sub", () => {
  it("resolves a knight unknown to holders/transfers via by-sub", async () => {
    const { createServer } = await import("node:http");
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.url === "/api/oidc/token") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: "stub-at", expires_in: 3600 }));
        } else if (req.url === "/api/bricks") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify([
              { color: "blue", holderId: 4, holderName: "thomas" },
              { color: "red", holderId: 2, holderName: "yann" },
            ]),
          );
        } else if (req.url === "/api/users/dev%3Aalice" || req.url === "/api/users/dev:alice") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({ id: 9, sub: "dev:alice", displayName: "Alice", role: "knight" }),
          );
        } else if (req.url === "/api/bricks/blue/transfer") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ transferId: 21, holderId: 9, holderName: "Alice" }));
        } else if (req.url === "/api/transfers") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify([]));
        } else {
          res.writeHead(404);
          res.end("{}");
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    try {
      const port = (server.address() as { port: number }).port;
      const { buildApp } = await import("../src/app.js");
      const { loadConfig } = await import("../src/config.js");
      const { app } = await buildApp({
        config: loadConfig({
          ...process.env,
          NODE_ENV: "test",
          PORT: "32306",
          APP_ORIGIN: "http://localhost:32306",
          DATABASE_PATH: ":memory:",
          SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
          BRICK_ENABLED: "true",
          BRICK_API_URL: `http://127.0.0.1:${port}`,
          OIDC_ISSUER: `http://127.0.0.1:${port}`,
          BRICK_CLIENT_ID: "x",
          BRICK_CLIENT_SECRET: "y",
          BRICK_API_RESOURCE: "https://brique.patates.club",
          DEV_LOGIN: "true",
        } as NodeJS.ProcessEnv),
        skipOidcDiscovery: true,
      });
      const login = await app.inject({
        method: "POST",
        url: "/api/auth/dev-login",
        payload: { user: "alice" },
      });
      const setCookie = login.headers["set-cookie"];
      const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(
        ";",
      )[0];
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
      sqlite
        .prepare(`UPDATE users SET is_knight = 1, display_name = 'Alice' WHERE id = ?`)
        .run(me.json().id as string);
      const req = await app.inject({
        method: "POST",
        url: "/api/v1/marketer/request",
        headers: { cookie },
        payload: { brickAttest: "I take the blue brick" },
      });
      expect(req.statusCode).toBe(200);
      expect(req.json().isMarketer).toBe(true);
      const stored = sqlite
        .prepare(`SELECT brique_user_id FROM users WHERE id = ?`)
        .get(me.json().id as string) as { brique_user_id: number };
      expect(stored.brique_user_id).toBe(9);
      await app.close();
    } finally {
      server.close();
    }
  });
});

describe("marketer request while already holding blue", () => {
  it("grants without transferring", async () => {
    const { createServer } = await import("node:http");
    let transfers = 0;
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.url === "/api/oidc/token") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: "stub-at", expires_in: 3600 }));
        } else if (req.url === "/api/bricks") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify([{ color: "blue", holderId: 9, holderName: "Alice" }]));
        } else if (req.url === "/api/users/dev%3Aalice" || req.url === "/api/users/dev:alice") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({ id: 9, sub: "dev:alice", displayName: "Alice", role: "knight" }),
          );
        } else if (req.url === "/api/bricks/blue/transfer") {
          transfers++;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ transferId: 99, holderId: 9, holderName: "Alice" }));
        } else if (req.url === "/api/transfers") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify([]));
        } else {
          res.writeHead(404);
          res.end("{}");
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    try {
      const port = (server.address() as { port: number }).port;
      const { buildApp } = await import("../src/app.js");
      const { loadConfig } = await import("../src/config.js");
      const { app } = await buildApp({
        config: loadConfig({
          ...process.env,
          NODE_ENV: "test",
          PORT: "32308",
          APP_ORIGIN: "http://localhost:32308",
          DATABASE_PATH: ":memory:",
          SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
          BRICK_ENABLED: "true",
          BRICK_API_URL: `http://127.0.0.1:${port}`,
          OIDC_ISSUER: `http://127.0.0.1:${port}`,
          BRICK_CLIENT_ID: "x",
          BRICK_CLIENT_SECRET: "y",
          BRICK_API_RESOURCE: "https://brique.patates.club",
          DEV_LOGIN: "true",
        } as NodeJS.ProcessEnv),
        skipOidcDiscovery: true,
      });
      const login = await app.inject({
        method: "POST",
        url: "/api/auth/dev-login",
        payload: { user: "alice" },
      });
      const setCookie = login.headers["set-cookie"];
      const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(
        ";",
      )[0];
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
      sqlite
        .prepare(`UPDATE users SET is_knight = 1, display_name = 'Alice' WHERE id = ?`)
        .run(me.json().id as string);
      const req = await app.inject({
        method: "POST",
        url: "/api/v1/marketer/request",
        headers: { cookie },
        payload: { brickAttest: "I take the blue brick" },
      });
      expect(req.statusCode).toBe(200);
      expect(req.json().isMarketer).toBe(true);
      expect(transfers).toBe(0);
      await app.close();
    } finally {
      server.close();
    }
  });
});

describe("blue holder recognized without take (regression: owner offered takeover)", () => {
  async function stubBlueHolder() {
    const { createServer } = await import("node:http");
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.url === "/api/oidc/token") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: "stub-at", expires_in: 3600 }));
        } else if (req.url === "/api/bricks") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify([{ color: "blue", holderId: 9, holderName: "Yann" }]));
        } else if (req.url === "/api/transfers") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify([]));
        } else {
          res.writeHead(404);
          res.end("{}");
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    return server;
  }

  async function bootWithBricks(port: number) {
    const { buildApp } = await import("../src/app.js");
    const { loadConfig } = await import("../src/config.js");
    const { app } = await buildApp({
      config: loadConfig({
        ...process.env,
        NODE_ENV: "test",
        PORT: "32309",
        APP_ORIGIN: "http://localhost:32309",
        DATABASE_PATH: ":memory:",
        SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
        BRICK_ENABLED: "true",
        BRICK_API_URL: `http://127.0.0.1:${port}`,
        OIDC_ISSUER: `http://127.0.0.1:${port}`,
        BRICK_CLIENT_ID: "x",
        BRICK_CLIENT_SECRET: "y",
        BRICK_API_RESOURCE: "https://brique.patates.club",
        DEV_LOGIN: "true",
      } as NodeJS.ProcessEnv),
      skipOidcDiscovery: true,
    });
    return app;
  }

  it("GET /marketer/me auto-promotes the knight holding blue (no take click)", async () => {
    const server = await stubBlueHolder();
    try {
      const port = (server.address() as { port: number }).port;
      const app = await bootWithBricks(port);
      const login = await app.inject({
        method: "POST",
        url: "/api/auth/dev-login",
        payload: { user: "yann" },
      });
      const setCookie = login.headers["set-cookie"];
      const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(
        ";",
      )[0];
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
      sqlite
        .prepare(`UPDATE users SET is_knight = 1, display_name = 'Yann' WHERE id = ?`)
        .run(me.json().id as string);
      const status = await app.inject({
        method: "GET",
        url: "/api/v1/marketer/me",
        headers: { cookie },
      });
      expect(status.statusCode).toBe(200);
      expect(status.json().isMarketer).toBe(true);
      expect(status.json().brickHold).toBe("blue");
      await app.close();
    } finally {
      server.close();
    }
  });

  it("watchdog promotes the blue holder when no local marketer exists", async () => {
    const server = await stubBlueHolder();
    try {
      const port = (server.address() as { port: number }).port;
      const app = await bootWithBricks(port);
      const { checkMarketerOnce, __resetWatchdogForTests } =
        await import("../src/bricks/watchdog.js");
      __resetWatchdogForTests();
      const login = await app.inject({
        method: "POST",
        url: "/api/auth/dev-login",
        payload: { user: "yann" },
      });
      const setCookie = login.headers["set-cookie"];
      const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(
        ";",
      )[0];
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
      // Knight known only by display name: no cached brique_user_id, never
      // clicked "take" — the exact state from the bug report.
      sqlite
        .prepare(
          `UPDATE users SET is_knight = 1, is_marketer = 0, brique_user_id = NULL, display_name = 'Yann' WHERE id = ?`,
        )
        .run(me.json().id as string);
      const { loadConfig } = await import("../src/config.js");
      const cfg = loadConfig({
        ...process.env,
        NODE_ENV: "test",
        PORT: "32309",
        APP_ORIGIN: "http://localhost:32309",
        DATABASE_PATH: ":memory:",
        SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
        BRICK_ENABLED: "true",
        BRICK_API_URL: `http://127.0.0.1:${port}`,
        OIDC_ISSUER: `http://127.0.0.1:${port}`,
        BRICK_CLIENT_ID: "x",
        BRICK_CLIENT_SECRET: "y",
        BRICK_API_RESOURCE: "https://brique.patates.club",
        DEV_LOGIN: "true",
      } as NodeJS.ProcessEnv);
      const r = await checkMarketerOnce(app, cfg);
      expect(r.action).toBe("promote");
      const status = await app.inject({
        method: "GET",
        url: "/api/v1/marketer/me",
        headers: { cookie },
      });
      expect(status.json().isMarketer).toBe(true);
      await app.close();
    } finally {
      server.close();
    }
  });
});
