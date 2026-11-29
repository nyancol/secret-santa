import { describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  buildBugBody,
  buildFeatureBody,
  buildReporter,
  createGithubIssue,
} from "../src/feedback/github-app.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32401",
    APP_ORIGIN: "http://localhost:32401",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    ...extra,
  } as NodeJS.ProcessEnv);
}

function testKeyPair() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return privateKey.export({ type: "pkcs8", format: "pem" }).toString();
}

async function bootWithFeedback(fetchFn?: typeof fetch, feedbackEnv: Record<string, string> = {}) {
  const pem = testKeyPair();
  const config = testConfig({
    DEV_LOGIN: "true",
    FEEDBACK_GITHUB_APP_ID: "123",
    FEEDBACK_GITHUB_PRIVATE_KEY: pem,
    FEEDBACK_GITHUB_INSTALLATION_ID: "456",
    FEEDBACK_GITHUB_REPO: "nyancol/secret-santa",
    ...feedbackEnv,
  });
  // Inject mock fetch by re-registering? buildApp wires real fetch; override via app route replacement:
  // Instead, test createGithubIssue directly and test route validation/503 here.
  const { app } = await buildApp({ config, skipOidcDiscovery: true });
  return { app, config, fetchFn };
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

describe("feedback body builders", () => {
  it("maps bug fields without secrets", () => {
    const body = buildBugBody({
      observed: "o",
      expected: "e",
      repro: "r",
      reporter: buildReporter({ displayName: "alice", userId: "u1", version: "0.1.0" }),
    });
    expect(body).toContain("## Observed behavior");
    expect(body).toContain("## Expected behavior");
    expect(body).toContain("## Reproduction steps");
    expect(body).not.toContain("PRIVATE KEY");
  });

  it("maps feature fields", () => {
    const body = buildFeatureBody({
      problem: "p",
      done: "d",
      reporter: buildReporter({ displayName: null, userId: "u1", version: "0.1.0" }),
    });
    expect(body).toContain("## Problem");
    expect(body).toContain("## Done looks like");
  });
});

describe("POST /api/v1/feedback", () => {
  it("401 without session", async () => {
    const { app } = await bootWithFeedback();
    try {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/feedback",
        payload: { type: "bug", title: "t", observed: "o", expected: "e", repro: "r" },
      });
      expect(res.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("503 when feedback not configured", async () => {
    const { app } = await buildApp({
      config: testConfig({ DEV_LOGIN: "true" }),
      skipOidcDiscovery: true,
    });
    try {
      const cookie = await loginAs(app, "alice");
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/feedback",
        headers: { cookie },
        payload: { type: "bug", title: "t", observed: "o", expected: "e", repro: "r" },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: "feedback_not_configured" });
    } finally {
      await app.close();
    }
  });

  it("422 on missing fields and overlong title", async () => {
    const { app } = await bootWithFeedback();
    try {
      const cookie = await loginAs(app, "bob");
      const missing = await app.inject({
        method: "POST",
        url: "/api/v1/feedback",
        headers: { cookie },
        payload: { type: "bug", title: "t", observed: "o" },
      });
      expect(missing.statusCode).toBe(422);
      const long = await app.inject({
        method: "POST",
        url: "/api/v1/feedback",
        headers: { cookie },
        payload: {
          type: "idea",
          title: "x".repeat(141),
          problem: "p",
          done: "d",
        },
      });
      expect(long.statusCode).toBe(422);
    } finally {
      await app.close();
    }
  });

  it("500 maps github failure without leaking details", async () => {
    // Force a bad PEM so JWT mint fails -> 500 internal_error, no key in body.
    const config = testConfig({
      DEV_LOGIN: "true",
      FEEDBACK_GITHUB_APP_ID: "123",
      FEEDBACK_GITHUB_PRIVATE_KEY: "not-a-key",
      FEEDBACK_GITHUB_INSTALLATION_ID: "456",
    });
    const { app } = await buildApp({ config, skipOidcDiscovery: true });
    try {
      const cookie = await loginAs(app, "carol");
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/feedback",
        headers: { cookie },
        payload: { type: "idea", title: "hello", problem: "p".repeat(10), done: "d".repeat(10) },
      });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: "internal_error" });
      expect(JSON.stringify(res.json())).not.toContain("not-a-key");
    } finally {
      await app.close();
    }
  });
});

describe("createGithubIssue with mocked fetch", () => {
  it("mints token per request and posts the issue", async () => {
    const pem = testKeyPair();
    const creds = {
      appId: "123",
      privateKeyPem: pem,
      installationId: "456",
      repo: "nyancol/secret-santa",
    };
    const calls: string[] = [];
    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push(u);
      if (u.endsWith("/access_tokens")) {
        return new Response(JSON.stringify({ token: "tok-abc" }), { status: 201 });
      }
      expect(init?.headers).toMatchObject({ Authorization: "Bearer tok-abc" });
      const body = JSON.parse(String(init?.body));
      expect(body.labels).toContain("needs-discussion");
      return new Response(
        JSON.stringify({ number: 42, html_url: "https://github.com/x/y/issues/42" }),
        {
          status: 201,
        },
      );
    }) as unknown as typeof fetch;
    const issue = await createGithubIssue(
      creds,
      { title: "[bug] t", body: "b", labels: ["bug", "needs-discussion"] },
      mockFetch,
      2000,
    );
    expect(issue).toEqual({ number: 42, url: "https://github.com/x/y/issues/42" });
    expect(calls).toHaveLength(2);
  });
});
