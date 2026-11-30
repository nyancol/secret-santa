import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32402",
    APP_ORIGIN: "http://localhost:32402",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    ...extra,
  } as NodeJS.ProcessEnv);
}

function makePlaylist(files: { sub: string; name: string; content?: string }[]): string {
  const dir = mkdtempSync(join(tmpdir(), "santa-playlist-"));
  for (const f of files) {
    mkdirSync(join(dir, f.sub), { recursive: true });
    writeFileSync(join(dir, f.sub, f.name), f.content ?? "x".repeat(1024));
  }
  return dir;
}

async function loginAs(app: any, name: string) {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: { user: name },
  });
  expect(login.statusCode).toBe(200);
  const setCookie = login.headers["set-cookie"];
  return (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
}

describe("GET /api/v1/playlist", () => {
  it("401 without session", async () => {
    const dir = makePlaylist([{ sub: "normal", name: "jingle.mp3" }]);
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: dir }),
      skipOidcDiscovery: true,
    });
    try {
      expect((await app.inject({ method: "GET", url: "/api/v1/playlist" })).statusCode).toBe(401);
      expect(
        (await app.inject({ method: "GET", url: "/api/v1/playlist/stream/x" })).statusCode,
      ).toBe(401);
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists paired tracks with derived titles", async () => {
    const dir = makePlaylist([
      { sub: "normal", name: "carol_of_the_bells.mp3" },
      { sub: "metal", name: "carol_of_the_bells.mp3" },
      { sub: "normal", name: "jingle-bells.m4a" },
      { sub: "normal", name: "notes.txt" },
      { sub: "metal", name: "unpaired.mp3" },
    ]);
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: dir }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({ method: "GET", url: "/api/v1/playlist", headers: { cookie } });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.tracks).toHaveLength(2);
      const carol = body.tracks.find((t: { id: string }) => t.id === "carol-of-the-bells");
      expect(carol.title).toBe("carol of the bells");
      expect(carol.streamUrl).toBe("/api/v1/playlist/stream/carol-of-the-bells");
      expect(carol.metalStreamUrl).toBe("/api/v1/playlist/stream/carol-of-the-bells/metal");
      const jingle = body.tracks.find((t: { id: string }) => t.id === "jingle-bells");
      expect(jingle.title).toBe("jingle bells");
      expect(jingle.metalStreamUrl).toBeUndefined();
      // .txt excluded, unpaired metal file not listed.
      expect(JSON.stringify(body)).not.toContain("notes");
      expect(JSON.stringify(body)).not.toContain("unpaired");
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns empty list when the directory is missing", async () => {
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: "/nonexistent-playlist-dir" }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({ method: "GET", url: "/api/v1/playlist", headers: { cookie } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ tracks: [] });
    } finally {
      await app.close();
    }
  });
});

describe("playlist dir resolution", () => {
  it("falls back to PLAYLIST_HOST_DIR when PLAYLIST_DIR is unset", async () => {
    const dir = makePlaylist([{ sub: "normal", name: "song.mp3" }]);
    const env = { ...process.env } as NodeJS.ProcessEnv;
    delete env.PLAYLIST_DIR;
    const config = loadConfig({
      ...env,
      NODE_ENV: "test",
      PORT: "32403",
      APP_ORIGIN: "http://localhost:32403",
      DATABASE_PATH: ":memory:",
      SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
      DEV_LOGIN: "true",
      PLAYLIST_HOST_DIR: dir,
    });
    expect(config.playlistDir).toBe(dir);
    const { app } = await buildApp({ config, skipOidcDiscovery: true });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({ method: "GET", url: "/api/v1/playlist", headers: { cookie } });
      expect(res.statusCode).toBe(200);
      expect(res.json().tracks).toHaveLength(1);
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("GET /api/v1/playlist/stream/:id", () => {
  it("streams full bytes with Accept-Ranges", async () => {
    const content = "AUDIO".repeat(500);
    const dir = makePlaylist([{ sub: "normal", name: "song.mp3", content }]);
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: dir }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/playlist/stream/song",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe("audio/mpeg");
      expect(res.headers["accept-ranges"]).toBe("bytes");
      expect(res.body).toBe(content);
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serves 206 partial content for Range requests", async () => {
    const content = "0123456789".repeat(100);
    const dir = makePlaylist([{ sub: "normal", name: "song.mp3", content }]);
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: dir }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/playlist/stream/song",
        headers: { cookie, range: "bytes=10-19" },
      });
      expect(res.statusCode).toBe(206);
      expect(res.headers["content-range"]).toBe(`bytes 10-19/${content.length}`);
      expect(res.body).toBe(content.slice(10, 20));
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("404 for unknown ids and unpaired metal variants", async () => {
    const dir = makePlaylist([{ sub: "normal", name: "song.mp3" }]);
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: dir }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const missing = await app.inject({
        method: "GET",
        url: "/api/v1/playlist/stream/nope",
        headers: { cookie },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ error: "not_found" });
      const unpairedMetal = await app.inject({
        method: "GET",
        url: "/api/v1/playlist/stream/song/metal",
        headers: { cookie },
      });
      expect(unpairedMetal.statusCode).toBe(404);
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("422 for malformed ids, router-level reject for over-long ids, 500 for non-directory", async () => {
    const dir = makePlaylist([{ sub: "normal", name: "song.mp3" }]);
    const notADir = join(dir, "normal", "song.mp3");
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: notADir }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      // Short but malformed (space) reaches the handler: 422.
      const bad = await app.inject({
        method: "GET",
        url: "/api/v1/playlist/stream/a%20b",
        headers: { cookie },
      });
      expect(bad.statusCode).toBe(422);
      expect(bad.json()).toEqual({ error: "validation_error" });
      // Over-long segments never reach the handler (Fastify maxParamLength):
      // secure router-level reject, never audio bytes.
      const long = await app.inject({
        method: "GET",
        url: `/api/v1/playlist/stream/${"a".repeat(200)}`,
        headers: { cookie },
      });
      expect([404, 414]).toContain(long.statusCode);
      const broken = await app.inject({
        method: "GET",
        url: "/api/v1/playlist",
        headers: { cookie },
      });
      expect(broken.statusCode).toBe(500);
      expect(broken.json()).toEqual({ error: "internal_error" });
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("422 for traversal ids", async () => {
    const dir = makePlaylist([{ sub: "normal", name: "song.mp3" }]);
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true", PLAYLIST_DIR: dir }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/playlist/stream/%2E%2E",
        headers: { cookie },
      });
      expect([404, 422]).toContain(res.statusCode);
      expect(res.body).not.toContain("song");
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
