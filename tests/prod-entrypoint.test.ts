import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  approleLogin,
  bootstrapState,
  DEFAULT_BAO_ADDR,
  fetchKvSub,
  loadVaultEnv,
  REQUIRED_ENVS,
  revokeSelf,
  VaultError,
} from "../docker/prod-entrypoint.mjs";

const ENTRYPOINT = new URL("../docker/prod-entrypoint.mjs", import.meta.url).pathname;

// Vault-shaped fixtures (field names mirror preprod-secrets.sh).
const FIXTURES: Record<string, Record<string, unknown>> = {
  app: {
    app_origin: "https://santa.patates.club",
    session_secret: "super-secret-session-32-chars-minimum-ok",
  },
  "pocketid/client_u2m": {
    issuer: "https://pocketid.patates.club",
    client_id: "santa-prod",
    client_secret: "pocketid-secret",
  },
  "pocketid/brique_user": {
    client_id: "brique-santa-prod",
    client_secret: "brique-service-secret",
  },
  resend: {
    smtp_host: "smtp.resend.com",
    smtp_port: 587,
    smtp_user: "resend",
    api_key: "re_prod_key",
    smtp_secure: false,
    smtp_from: "Secret Santa <noreply@santa.patates.club>",
  },
  "github-app": {
    app_id: "123456",
    private_key: "-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n",
    installation_id: "187225657",
    repo: "nyancol/secret-santa",
  },
  // OPTIONAL snapshot hook mapping (zerobyte webhook token).
  backup: {
    hook_secret: "hook-token-value",
  },
};

interface Seen {
  loginBody?: unknown;
  loginToken?: string | null;
  revokeToken?: string | null;
  revokeCalls: number;
}

function startStub(
  overrides: Record<string, Record<string, unknown> | null> = {},
  loginStatus = 200,
) {
  const seen: Seen = { revokeCalls: 0 };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      if (req.url === "/v1/auth/approle/login" && req.method === "POST") {
        seen.loginBody = JSON.parse(body || "{}");
        if (loginStatus !== 200) return send(loginStatus, { errors: ["forbidden"] });
        return send(200, { auth: { client_token: "test-token" } });
      }
      if (req.url === "/v1/auth/token/revoke-self" && req.method === "POST") {
        seen.revokeCalls += 1;
        seen.revokeToken = req.headers["x-vault-token"] ?? null;
        return send(200, {});
      }
      const prefix = "/v1/secret/data/santa/prod/";
      if (req.url?.startsWith(prefix) && req.method === "GET") {
        seen.loginToken = req.headers["x-vault-token"] ?? null;
        const sub = req.url.slice(prefix.length);
        if (sub in overrides) {
          const data = overrides[sub];
          return data === null
            ? send(404, { errors: ["not found"] })
            : send(200, { data: { data } });
        }
        return send(200, { data: { data: FIXTURES[sub] ?? {} } });
      }
      return send(404, { errors: ["not found"] });
    });
  });
  return new Promise<{ url: string; seen: Seen; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        seen,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

let closer: (() => Promise<void>) | null = null;
afterEach(async () => {
  if (closer) {
    await closer();
    closer = null;
  }
});

const BOOTSTRAP = { BAO_ROLE_ID: "role-id", BAO_SECRET_ID: "secret-id" };

describe("prod entrypoint (OpenBao AppRole boot loader)", () => {
  it("maps every vault field to its env var and revokes the token", async () => {
    const { url, seen, close } = await startStub();
    closer = close;
    const overlay = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url });
    expect(overlay).toMatchObject({
      APP_ORIGIN: "https://santa.patates.club",
      SESSION_SECRET: "super-secret-session-32-chars-minimum-ok",
      OIDC_ISSUER: "https://pocketid.patates.club",
      OIDC_CLIENT_ID: "santa-prod",
      OIDC_CLIENT_SECRET: "pocketid-secret",
      BRICK_CLIENT_ID: "brique-santa-prod",
      BRICK_CLIENT_SECRET: "brique-service-secret",
      SMTP_HOST: "smtp.resend.com",
      SMTP_PORT: "587",
      SMTP_USER: "resend",
      SMTP_PASS: "re_prod_key",
      SMTP_SECURE: "false",
      SMTP_FROM: "Secret Santa <noreply@santa.patates.club>",
      FEEDBACK_GITHUB_APP_ID: "123456",
      FEEDBACK_GITHUB_PRIVATE_KEY: expect.stringContaining("BEGIN PRIVATE KEY"),
      FEEDBACK_GITHUB_INSTALLATION_ID: "187225657",
      FEEDBACK_GITHUB_REPO: "nyancol/secret-santa",
      SNAPSHOT_HOOK_TOKEN: "hook-token-value",
      EMAIL_MODE: "smtp",
    });
    // Token used for reads, then revoked immediately (with-santa-dev model).
    expect(seen.loginToken).toBe("test-token");
    expect(seen.revokeCalls).toBe(1);
    expect(seen.revokeToken).toBe("test-token");
    expect(seen.loginBody).toEqual({ role_id: "role-id", secret_id: "secret-id" });
  });

  it("keeps an explicit EMAIL_MODE instead of defaulting to smtp", async () => {
    const { url, close } = await startStub();
    closer = close;
    const overlay = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url, EMAIL_MODE: "auto" });
    // Explicit values stay out of the overlay: the app reads process.env,
    // where "auto" is already set — the entrypoint must not override it.
    expect(overlay).not.toHaveProperty("EMAIL_MODE");
  });

  it("skips empty vault values so app config defaults apply", async () => {
    const { url, close } = await startStub({ resend: { ...FIXTURES.resend, smtp_user: "" } });
    closer = close;
    const overlay = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url });
    expect(overlay).not.toHaveProperty("SMTP_USER");
    expect(overlay.SMTP_HOST).toBe("smtp.resend.com");
  });

  it("treats the brick pair as optional (feature-gated, not boot-required)", async () => {
    // Block present but fields empty: no overlay entries, boot still green —
    // BRICK_ENABLED stays structural and config.ts gates enabled-brick.
    const { url, close } = await startStub({
      "pocketid/brique_user": { client_id: "", client_secret: "" },
    });
    closer = close;
    const overlay = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url });
    expect(overlay).not.toHaveProperty("BRICK_CLIENT_ID");
    expect(overlay).not.toHaveProperty("BRICK_CLIENT_SECRET");
    expect(overlay.SESSION_SECRET).toBe("super-secret-session-32-chars-minimum-ok");
  });

  it("maps the optional snapshot hook token but never requires it", () => {
    // OPTIONAL = not in REQUIRED_ENVS: an absent vault entry must never
    // abort the boot, only leave the endpoint disabled.
    expect(REQUIRED_ENVS).not.toContain("SNAPSHOT_HOOK_TOKEN");
  });

  it("absent backup secret leaves SNAPSHOT_HOOK_TOKEN unset without failing the boot", async () => {
    // Vault without the backup entry (KV 404): optional read resolves null.
    const { url, close } = await startStub({ backup: null });
    closer = close;
    const overlay = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url });
    expect(overlay).not.toHaveProperty("SNAPSHOT_HOOK_TOKEN");
    expect(overlay.SESSION_SECRET).toBe("super-secret-session-32-chars-minimum-ok");
  });

  it("empty backup secret leaves SNAPSHOT_HOOK_TOKEN unset (endpoint disabled)", async () => {
    const { url, close } = await startStub({ backup: { hook_secret: "" } });
    closer = close;
    const overlay = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url });
    expect(overlay).not.toHaveProperty("SNAPSHOT_HOOK_TOKEN");
  });

  it("fails closed on a missing required value without leaking secrets", async () => {
    const { url, close } = await startStub({ resend: { ...FIXTURES.resend, api_key: "" } });
    closer = close;
    const err = await loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url }).catch((e) => e);
    expect(err).toBeInstanceOf(VaultError);
    expect(String(err)).toContain("SMTP_PASS");
    expect(String(err)).not.toContain("re_prod_key");
    expect(String(err)).not.toContain("super-secret");
  });

  it("fails closed on AppRole login failure", async () => {
    const { url, seen, close } = await startStub({}, 403);
    closer = close;
    await expect(loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: url })).rejects.toThrow(VaultError);
    expect(seen.revokeCalls).toBe(0);
  });

  it("fails closed on an unreachable OpenBao", async () => {
    await expect(loadVaultEnv({ ...BOOTSTRAP, BAO_ADDR: "http://127.0.0.1:1" })).rejects.toThrow(
      /Cannot reach OpenBao/,
    );
  });

  it("defaults BAO_ADDR to the container name on the shared network", () => {
    expect(DEFAULT_BAO_ADDR).toBe("http://openbao:8200");
  });

  it("approleLogin rejects a token-less response", async () => {
    const { url, close } = await startStub();
    closer = close;
    // Point at a path that returns {} for login by using a stub-less fetch.
    const fakeFetch = async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    await expect(approleLogin(url, "r", "s", fakeFetch as typeof fetch)).rejects.toThrow(
      /no client token/,
    );
  });

  it("fetchKvSub rejects an empty data envelope", async () => {
    const fakeFetch = async () =>
      new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    await expect(
      fetchKvSub("http://x", "tok", "secret", "santa/prod", "app", fakeFetch as typeof fetch),
    ).rejects.toThrow(/no data/);
  });

  it("optional sub: a 403 policy error still fails loudly (never silently disabled)", async () => {
    const forbiddenFetch = async () =>
      new Response(JSON.stringify({ errors: ["permission denied"] }), { status: 403 });
    await expect(
      fetchKvSub(
        "http://x",
        "tok",
        "secret",
        "santa/prod",
        "backup",
        forbiddenFetch as typeof fetch,
        {
          optional: true,
        },
      ),
    ).rejects.toThrow(VaultError);
  });

  it("optional sub: an empty data envelope resolves null instead of throwing", async () => {
    const emptyFetch = async () =>
      new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    await expect(
      fetchKvSub("http://x", "tok", "secret", "santa/prod", "backup", emptyFetch as typeof fetch, {
        optional: true,
      }),
    ).resolves.toBeNull();
  });

  it("revokeSelf failure only warns (values are already in RAM)", async () => {
    const failingFetch = async () => new Response("nope", { status: 500 });
    await expect(
      revokeSelf("http://x", "tok", failingFetch as typeof fetch),
    ).resolves.toBeUndefined();
  });

  it("bootstrapState: absent pair disables, half pair throws", () => {
    expect(bootstrapState({})).toEqual({ enabled: false });
    expect(bootstrapState({ BAO_ROLE_ID: "", BAO_SECRET_ID: "" })).toEqual({ enabled: false });
    expect(bootstrapState({ BAO_ROLE_ID: "  ", BAO_SECRET_ID: "" })).toEqual({ enabled: false });
    expect(bootstrapState(BOOTSTRAP).enabled).toBe(true);
    expect(() => bootstrapState({ BAO_ROLE_ID: "r" })).toThrow(VaultError);
    expect(() => bootstrapState({ BAO_SECRET_ID: "s" })).toThrow(VaultError);
  });

  // Async spawn (never spawnSync): the stub OpenBao server lives in this
  // process, and a sync spawn would block the event loop so the stub could
  // never answer the child — a guaranteed deadlock.
  function runEntrypoint(args: string[], env: Record<string, string | undefined>) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (resolve, reject) => {
        const child = spawn("node", [ENTRYPOINT, ...args], { env: env as never });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error(`entrypoint timed out. stdout=${stdout} stderr=${stderr}`));
        }, 15000);
        child.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          resolve({ code, stdout, stderr });
        });
      },
    );
  }

  it("e2e: vault mode injects secrets and scrubs the SecretID", async () => {
    const { url, close } = await startStub();
    closer = close;
    const probe =
      "console.log(JSON.stringify({o:process.env.APP_ORIGIN,s:process.env.SESSION_SECRET,b:process.env.BAO_SECRET_ID,r:process.env.BAO_ROLE_ID,e:process.env.EMAIL_MODE}))";
    const { code, stdout, stderr } = await runEntrypoint(["node", "-e", probe], {
      ...process.env,
      BAO_ADDR: url,
      BAO_ROLE_ID: "role-id",
      BAO_SECRET_ID: "secret-id",
    });
    expect(stderr).not.toContain("VaultError");
    expect(code).toBe(0);
    const out = JSON.parse(stdout.trim().split("\n").at(-1) as string);
    expect(out).toMatchObject({
      o: "https://santa.patates.club",
      s: "super-secret-session-32-chars-minimum-ok",
      e: "smtp",
    });
    expect(out.b).toBeUndefined();
    expect(out.r).toBe("role-id");
  });

  it("e2e: vault mode is authoritative — an ambient optional target the vault did not provide is scrubbed", async () => {
    // Vault without the backup entry (404): SNAPSHOT_HOOK_TOKEN must end up
    // UNSET even if the orchestrator env carried a stale value, so the
    // fail-closed contract holds ("absent vault entry => endpoint disabled").
    const { url, close } = await startStub({ backup: null });
    closer = close;
    const probe = "console.log(JSON.stringify({t:process.env.SNAPSHOT_HOOK_TOKEN}))";
    const { code, stdout } = await runEntrypoint(["node", "-e", probe], {
      ...process.env,
      BAO_ADDR: url,
      BAO_ROLE_ID: "role-id",
      BAO_SECRET_ID: "secret-id",
      SNAPSHOT_HOOK_TOKEN: "stale-ambient-value",
    });
    expect(code).toBe(0);
    const out = JSON.parse(stdout.trim().split("\n").at(-1) as string);
    expect(out.t).toBeUndefined();
  });

  it("e2e: vault mode passes through a provided optional target", async () => {
    const { url, close } = await startStub();
    closer = close;
    const probe = "console.log(JSON.stringify({t:process.env.SNAPSHOT_HOOK_TOKEN}))";
    const { code, stdout } = await runEntrypoint(["node", "-e", probe], {
      ...process.env,
      BAO_ADDR: url,
      BAO_ROLE_ID: "role-id",
      BAO_SECRET_ID: "secret-id",
    });
    expect(code).toBe(0);
    const out = JSON.parse(stdout.trim().split("\n").at(-1) as string);
    expect(out.t).toBe("hook-token-value");
  });

  it("e2e: without bootstrap credentials it passes through untouched", async () => {
    const probe = "console.log('passthrough:'+process.env.APP_ORIGIN)";
    const { code, stdout } = await runEntrypoint(["node", "-e", probe], {
      ...process.env,
      APP_ORIGIN: "kept",
      BAO_ROLE_ID: "",
      BAO_SECRET_ID: "",
    });
    expect(code).toBe(0);
    expect(stdout).toContain("passthrough:kept");
  });
});
