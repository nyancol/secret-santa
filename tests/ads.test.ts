import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { checkMarketerOnce } from "../src/bricks/watchdog.js";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32301",
    APP_ORIGIN: "http://localhost:32301",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    BRICK_ENABLED: "false",
    ADS_MEDIA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "santa-ads-")),
    ...extra,
  } as NodeJS.ProcessEnv);
}

async function boot() {
  const { app } = await buildApp({
    config: testConfig({ DEV_LOGIN: "true" }),
    skipOidcDiscovery: true,
  });
  return app;
}

async function loginAs(app: any, name: string): Promise<{ cookie: string; id: string }> {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: { user: name },
  });
  expect(login.statusCode).toBe(200);
  const setCookie = login.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
  const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
  return { cookie, id: me.json().id as string };
}

function setFlags(app: any, userId: string, flags: { knight?: boolean; briqueUserId?: number }) {
  const sqlite = app.sqlite as import("better-sqlite3").Database;
  sqlite
    .prepare(`UPDATE users SET is_knight = ?, brique_user_id = ? WHERE id = ?`)
    .run(flags.knight ? 1 : 0, flags.briqueUserId ?? null, userId);
}

function multipart(
  fields: Record<string, string>,
  file?: { field: string; filename: string; mime: string; data: Buffer },
): { body: Buffer; contentType: string } {
  const boundary = "----santaadsboundary";
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`),
    );
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.mime}\r\n\r\n`,
      ),
    );
    parts.push(file.data);
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  } else {
    parts.push(Buffer.from(`--${boundary}--\r\n`));
  }
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function makeMarketer(
  app: any,
  name: string,
  briqueUserId = 42,
): Promise<{ cookie: string; id: string }> {
  const u = await loginAs(app, name);
  setFlags(app, u.id, { knight: true, briqueUserId });
  const req = await app.inject({
    method: "POST",
    url: "/api/v1/marketer/request",
    headers: { cookie: u.cookie },
    payload: { brickAttest: "I take the blue brick" },
  });
  expect(req.statusCode).toBe(200);
  return u;
}

async function uploadBanner(
  app: any,
  cookie: string,
  opts: { alt?: string; linkUrl?: string; format?: string; mime?: string; data?: Buffer } = {},
): Promise<any> {
  const { body, contentType } = multipart(
    {
      format: opts.format ?? "banner-1200x120",
      alt: opts.alt ?? "shame socks",
      ...(opts.linkUrl ? { linkUrl: opts.linkUrl } : {}),
    },
    {
      field: "file",
      filename: "ad.png",
      mime: opts.mime ?? "image/png",
      data: opts.data ?? PNG_1X1,
    },
  );
  return app.inject({
    method: "POST",
    url: "/api/v1/library",
    headers: { cookie, "content-type": contentType },
    payload: body,
  });
}

async function makeActiveCampaign(app: any, cookie: string, linkUrl?: string) {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/campaigns",
    headers: { cookie },
    payload: { name: "Shame Socks" },
  });
  expect(created.statusCode).toBe(201);
  const campaignId = created.json().id as string;
  const up = await uploadBanner(app, cookie, linkUrl ? { linkUrl } : {});
  expect(up.statusCode).toBe(201);
  const libraryId = up.json().id as string;
  const slot = await app.inject({
    method: "PUT",
    url: `/api/v1/campaigns/${campaignId}/slots/top-header`,
    headers: { cookie },
    payload: { libraryItemId: libraryId },
  });
  expect(slot.statusCode).toBe(200);
  return { campaignId, libraryId };
}

describe("ads gates + marketer request (task 1.2)", () => {
  it("rejects non-knight campaign create with knight_required", async () => {
    const app = await boot();
    const { cookie, id } = await loginAs(app, "plainjoe");
    // Dev logins are knights by default; revoke to test the gate.
    const sqlite = app.sqlite as import("better-sqlite3").Database;
    sqlite.prepare(`UPDATE users SET is_knight = 0 WHERE id = ?`).run(id);
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/campaigns",
      headers: { cookie },
      payload: { name: "x" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("knight_required");
    await app.close();
  });

  it("grants marketer without any Brique login (service user resolves identity)", async () => {
    const app = await boot();
    const { cookie, id } = await loginAs(app, "knightbob");
    setFlags(app, id, { knight: true });
    const req = await app.inject({
      method: "POST",
      url: "/api/v1/marketer/request",
      headers: { cookie },
      payload: { brickAttest: "I take the blue brick" },
    });
    expect(req.statusCode).toBe(200);
    expect(req.json().isMarketer).toBe(true);
    await app.close();
  });

  it("returns 422 when the service user cannot resolve the knight", async () => {
    const { buildApp } = await import("../src/app.js");
    const { loadConfig } = await import("../src/config.js");
    const { app } = await buildApp({
      config: loadConfig({
        ...process.env,
        NODE_ENV: "test",
        PORT: "32304",
        APP_ORIGIN: "http://localhost:32304",
        DATABASE_PATH: ":memory:",
        SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
        BRICK_ENABLED: "true",
        BRICK_API_URL: "http://127.0.0.1:9",
        OIDC_ISSUER: "http://127.0.0.1:9",
        BRICK_CLIENT_ID: "x",
        BRICK_CLIENT_SECRET: "y",
        DEV_LOGIN: "true",
      } as NodeJS.ProcessEnv),
      skipOidcDiscovery: true,
    });
    const { cookie } = await loginAs(app, "unknownknight");
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    const sqlite = app.sqlite as import("better-sqlite3").Database;
    sqlite.prepare(`UPDATE users SET is_knight = 1 WHERE id = ?`).run(me.json().id as string);
    const req = await app.inject({
      method: "POST",
      url: "/api/v1/marketer/request",
      headers: { cookie },
      payload: { brickAttest: "I take the blue brick" },
    });
    expect(req.statusCode).toBe(422);
    expect(req.json().error).toBe("brique_identity_unresolved");
    await app.close();
  });

  it("grants marketer locally when Brique is off and enforces gates", async () => {
    const app = await boot();
    const { cookie, id } = await loginAs(app, "knightann");
    setFlags(app, id, { knight: true, briqueUserId: 42 });

    const bad = await app.inject({
      method: "POST",
      url: "/api/v1/marketer/request",
      headers: { cookie },
      payload: { brickAttest: "nope" },
    });
    expect(bad.statusCode).toBe(422);

    const req = await app.inject({
      method: "POST",
      url: "/api/v1/marketer/request",
      headers: { cookie },
      payload: { brickAttest: "I take the blue brick" },
    });
    expect(req.statusCode).toBe(200);
    expect(req.json().isMarketer).toBe(true);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/marketer/me",
      headers: { cookie },
    });
    expect(me.json().isMarketer).toBe(true);

    // marketer can create; other knight cannot
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/campaigns",
      headers: { cookie },
      payload: { name: "Shame Socks" },
    });
    expect(created.statusCode).toBe(201);

    const other = await loginAs(app, "knightzed");
    setFlags(app, other.id, { knight: true, briqueUserId: 7 });
    const denied = await app.inject({
      method: "POST",
      url: "/api/v1/campaigns",
      headers: { cookie: other.cookie },
      payload: { name: "nope" },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error).toBe("forbidden");
    await app.close();
  });
});

describe("ads library + slots + serve + tracking (tasks 2.2/3.1/3.2)", () => {
  it("uploads, validates, assigns, serves, swaps and protects assigned items", async () => {
    const app = await boot();
    const { cookie } = await makeMarketer(app, "libann");

    const badMime = await uploadBanner(app, cookie, { mime: "text/plain" });
    expect(badMime.statusCode).toBe(422);

    const badShape = await uploadBanner(app, cookie, { format: "mid-feed" });
    expect(badShape.statusCode).toBe(422);

    const up = await uploadBanner(app, cookie, { linkUrl: "https://example.com/socks" });
    expect(up.statusCode).toBe(201);
    const libraryId = up.json().id as string;

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/campaigns",
      headers: { cookie },
      payload: { name: "Swap Test" },
    });
    const campaignId = created.json().id as string;

    const badPlacement = await app.inject({
      method: "PUT",
      url: `/api/v1/campaigns/${campaignId}/slots/sidebar`,
      headers: { cookie },
      payload: { libraryItemId: libraryId },
    });
    expect(badPlacement.statusCode).toBe(422);

    const slot = await app.inject({
      method: "PUT",
      url: `/api/v1/campaigns/${campaignId}/slots/top-header`,
      headers: { cookie },
      payload: { libraryItemId: libraryId },
    });
    expect(slot.statusCode).toBe(200);

    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/library/${libraryId}`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(409);

    // activate then serve
    await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/${campaignId}/submit`,
      headers: { cookie },
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/${campaignId}/activate`,
      headers: { cookie },
    });
    const serve = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    expect(serve.statusCode).toBe(200);
    expect(serve.json().libraryItemId).toBe(libraryId);
    expect(serve.json().clickable).toBe(true);

    const badServe = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=sidebar",
      headers: { cookie },
    });
    expect(badServe.statusCode).toBe(422);

    // swap mid-campaign
    const up2 = await uploadBanner(app, cookie, { alt: "second shame" });
    const lib2 = up2.json().id as string;
    const swap = await app.inject({
      method: "PUT",
      url: `/api/v1/campaigns/${campaignId}/slots/top-header`,
      headers: { cookie },
      payload: { libraryItemId: lib2 },
    });
    expect(swap.statusCode).toBe(200);
    const serve2 = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    expect(serve2.json().libraryItemId).toBe(lib2);
    expect(serve2.json().clickable).toBe(false);
    await app.close();
  });

  it("counts impressions/clicks once and builds a zero-filled day table", async () => {
    const app = await boot();
    const { cookie } = await makeMarketer(app, "trackann");
    const { campaignId, libraryId } = await makeActiveCampaign(
      app,
      cookie,
      "https://example.com/x",
    );
    const serve = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    const viewToken = serve.json().viewToken as string;

    const imp1 = await app.inject({
      method: "POST",
      url: `/api/v1/ads/${libraryId}/impression`,
      headers: { cookie },
      payload: { viewToken },
    });
    expect(imp1.statusCode).toBe(200);
    const imp2 = await app.inject({
      method: "POST",
      url: `/api/v1/ads/${libraryId}/impression`,
      headers: { cookie },
      payload: { viewToken },
    });
    expect(imp2.statusCode).toBe(200); // deduped, still ok

    const click = await app.inject({
      method: "POST",
      url: `/api/v1/ads/${libraryId}/click`,
      headers: { cookie },
      payload: { viewToken },
    });
    expect(click.statusCode).toBe(200);

    const stats = await app.inject({
      method: "GET",
      url: `/api/v1/campaigns/${campaignId}/stats`,
      headers: { cookie },
    });
    expect(stats.statusCode).toBe(200);
    const body = stats.json();
    expect(body.totals.impressions).toBe(1);
    expect(body.totals.clicks).toBe(1);
    expect(body.ctr).toBe(1);
    const today = new Date().toISOString().slice(0, 10);
    expect(body.byDay[body.byDay.length - 1].day).toBe(today);

    // static banner: click rejected
    const app2 = await boot();
    const m2 = await makeMarketer(app2, "staticann");
    const noclick = await (async () => {
      const c = await app2.inject({
        method: "POST",
        url: "/api/v1/campaigns",
        headers: { cookie: m2.cookie },
        payload: { name: "Static" },
      });
      const cid = c.json().id as string;
      const u = await uploadBanner(app2, m2.cookie, {});
      const lid = u.json().id as string;
      await app2.inject({
        method: "PUT",
        url: `/api/v1/campaigns/${cid}/slots/top-header`,
        headers: { cookie: m2.cookie },
        payload: { libraryItemId: lid },
      });
      await app2.inject({
        method: "POST",
        url: `/api/v1/campaigns/${cid}/submit`,
        headers: { cookie: m2.cookie },
      });
      await app2.inject({
        method: "POST",
        url: `/api/v1/campaigns/${cid}/activate`,
        headers: { cookie: m2.cookie },
      });
      const s = await app2.inject({
        method: "GET",
        url: "/api/v1/ads/serve?placement=top-header",
        headers: { cookie: m2.cookie },
      });
      const vt = s.json().viewToken as string;
      return app2.inject({
        method: "POST",
        url: `/api/v1/ads/${lid}/click`,
        headers: { cookie: m2.cookie },
        payload: { viewToken: vt },
      });
    })();
    expect(noclick.statusCode).toBe(422);
    expect(noclick.json().error).toBe("not_clickable");
    await app.close();
    await app2.close();
  });
});

describe("ads shape guards (task 4.3)", () => {
  it("validates URLs, alt text and formats without any DOM", async () => {
    const { isHttpsUrl, validateAlt, validateFormat } = await import("../src/ads/shapes.js");
    expect(isHttpsUrl("https://example.com/x")).toBe(true);
    expect(isHttpsUrl("http://example.com/x")).toBe(false);
    expect(isHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpsUrl(null)).toBe(false);
    expect(validateAlt("ok")).toBe(null);
    expect(validateAlt("")).not.toBe(null);
    expect(validateAlt("x".repeat(126))).not.toBe(null);
    expect(validateFormat("banner-1200x120")).toBe(null);
    expect(validateFormat("728x90")).not.toBe(null);
  });
});
describe("ads watchdog (task 2.4)", () => {
  it("reports disabled when Brique is off and unreachable without revoking", async () => {
    const app = await boot();
    const { __resetWatchdogForTests, checkMarketerOnce } =
      await import("../src/bricks/watchdog.js");
    __resetWatchdogForTests();
    const r = await checkMarketerOnce(
      app,
      testConfig({ DEV_LOGIN: "true", BRICK_ENABLED: "false" }),
    );
    expect(r.action).toBe("disabled");

    // Brique down: marketer kept, check audited as unreachable.
    const m = await makeMarketer(app, "watchann", 99);
    const badConfig = testConfig({
      DEV_LOGIN: "true",
      BRICK_ENABLED: "true",
      BRICK_API_URL: "http://127.0.0.1:9",
      OIDC_ISSUER: "http://127.0.0.1:9",
      BRICK_CLIENT_ID: "x",
      BRICK_CLIENT_SECRET: "y",
    });
    const r2 = await checkMarketerOnce(app, badConfig);
    expect(r2.action).toBe("unreachable");
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/marketer/me",
      headers: { cookie: m.cookie },
    });
    expect(me.json().isMarketer).toBe(true);
    expect(me.json().briqueVerified).toBe(false);
    await app.close();
  });
});

describe("ads lifecycle edges (tasks 2.1/2.3/1.3)", () => {
  it("replaces the campaign on create and hides banner after close", async () => {
    const app = await boot();
    const { cookie } = await makeMarketer(app, "edgeann");
    const c1 = await makeActiveCampaign(app, cookie);
    const c2create = await app.inject({
      method: "POST",
      url: "/api/v1/campaigns",
      headers: { cookie },
      payload: { name: "Second" },
    });
    expect(c2create.statusCode).toBe(201);
    // Old campaign auto-closed → its banner no longer serves.
    const old = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    expect(old.statusCode).toBe(204);

    const close = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/${c1.campaignId}/close`,
      headers: { cookie },
    });
    expect(close.statusCode).toBe(200);
    const serve = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    expect(serve.statusCode).toBe(204);
    await app.close();
  });

  it("lets any knight emergency-close the live campaign", async () => {
    const app = await boot();
    const { cookie } = await makeMarketer(app, "approvann");
    const { campaignId } = await makeActiveCampaign(app, cookie);
    const other = await loginAs(app, "approverbob");
    setFlags(app, other.id, { knight: true, briqueUserId: 55 });
    const close = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/${campaignId}/close`,
      headers: { cookie: other.cookie },
    });
    expect(close.statusCode).toBe(200);
    expect(close.json().status).toBe("closed");
    const serve = await app.inject({
      method: "GET",
      url: "/api/v1/ads/serve?placement=top-header",
      headers: { cookie },
    });
    expect(serve.statusCode).toBe(204);
    await app.close();
  });

  it("exposes ads routes in openapi.json", async () => {
    const app = await boot();
    const res = await app.inject({ method: "GET", url: "/api/v1/openapi.json" });
    expect(res.statusCode).toBe(200);
    const body = res.body;
    expect(body).toContain("/api/v1/campaigns");
    expect(body).toContain("/api/v1/ads/serve");
    expect(body).toContain("blue brick");
    await app.close();
  });

  it("rejects uploads with specific, actionable error codes", async () => {
    const app = await boot();
    const { cookie } = await makeMarketer(app, "uploaderr", 61);
    const badMime = await uploadBanner(app, cookie, { mime: "text/plain" });
    expect(badMime.statusCode).toBe(422);
    expect(badMime.json().details.reason).toBe("unsupported_type");

    const big = await uploadBanner(app, cookie, {
      data: Buffer.alloc(3 * 1024 * 1024, 1),
    });
    expect(big.statusCode).toBe(422);
    expect(big.json().details.reason).toBe("file_too_large");

    const boundary = "----nofile";
    const noFile = await app.inject({
      method: "POST",
      url: "/api/v1/library",
      headers: { cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.from(
        `------nofile\r\nContent-Disposition: form-data; name="format"\r\n\r\nbanner-1200x120\r\n------nofile\r\nContent-Disposition: form-data; name="alt"\r\n\r\nsome alt\r\n------nofile--\r\n`,
      ),
    });
    expect(noFile.statusCode).toBe(422);
    expect(noFile.json().details).toBe("missing_file");

    const badAlt = await uploadBanner(app, cookie, { alt: "" });
    expect(badAlt.statusCode).toBe(422);
    expect(badAlt.json().details).toBe("bad_alt");

    const badUrl = await uploadBanner(app, cookie, { linkUrl: "http://insecure.example.com/x" });
    expect(badUrl.statusCode).toBe(422);
    expect(badUrl.json().details).toBe("bad_url");
    await app.close();
  });
});
