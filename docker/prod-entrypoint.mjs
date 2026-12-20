#!/usr/bin/env node
// Prod boot loader: fetch secrets from OpenBao with the santa-prod AppRole,
// then exec the app with secrets in process memory only.
//
// Same trust model as the dev launcher (with-santa-dev): AppRole login,
// fetch KV values, revoke the token immediately, exec. The token never
// outlives the fetch, and secret values are never logged (names only).
//
// Activation: runs the vault path only when AppRole bootstrap credentials
// are present (BAO_ROLE_ID + BAO_SECRET_ID). Without
// them it execs the wrapped command untouched — that is the preprod/dev
// path, where secrets arrive via the container environment (.env.preprod).
// With half a credential pair (only one side set) it fails closed.
//
// Vault layout (santa-prod is read-only on these, mirrors preprod):
//   secret/santa/prod/app                  { app_origin, session_secret }
//   secret/santa/prod/pocketid/client_u2m  { issuer, client_id, client_secret }
//   secret/santa/prod/pocketid/brique_user { client_id, client_secret }
//   secret/santa/prod/resend               { smtp_host, smtp_port, smtp_user,
//                                            api_key, smtp_secure, smtp_from }
//   secret/santa/prod/github-app           { app_id, private_key,
//                                            installation_id, repo }
//   secret/santa/prod/backup               { hook_secret }   (OPTIONAL —
//                                            SNAPSHOT_HOOK_TOKEN; absent =
//                                            snapshot endpoint disabled)
//
// Env inputs (all optional except the bootstrap pair in prod):
//   BAO_ADDR            OpenBao base URL (default http://openbao:8200 — the
//                       container name on the shared openbao_default network)
//   BAO_ROLE_ID / BAO_SECRET_ID (the only two Arcane-held values in prod)
//   VAULT_KV_MOUNT      KV mount (default secret)
//   VAULT_PREFIX        key prefix under the mount (default santa/prod)
//   EMAIL_MODE          honoured when already set; in vault mode it defaults
//                       to smtp so a missing SMTP_HOST fails fast at boot
//                       instead of silently not sending (preprod pins the same
//                       value in .env.preprod).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const DEFAULT_BAO_ADDR = "http://openbao:8200";
export const DEFAULT_KV_MOUNT = "secret";
export const DEFAULT_PREFIX = "santa/prod";

// [kv sub-path, vault field, target env var, optional?]
// The 4th element marks an OPTIONAL mapping: an absent/empty vault sub-path
// leaves its target env unset (never fails the boot). Omit it for required
// mappings, whose absence aborts via REQUIRED_ENVS.
export const SECRET_MAP = [
  ["app", "app_origin", "APP_ORIGIN"],
  ["app", "session_secret", "SESSION_SECRET"],
  ["pocketid/client_u2m", "issuer", "OIDC_ISSUER"],
  ["pocketid/client_u2m", "client_id", "OIDC_CLIENT_ID"],
  ["pocketid/client_u2m", "client_secret", "OIDC_CLIENT_SECRET"],
  // Brique service-user (PocketID client_credentials pair). Optional:
  // feature-gated by the structural BRICK_ENABLED — config.ts's
  // enabled-requires-pair rule stays the fail-fast gate.
  ["pocketid/brique_user", "client_id", "BRICK_CLIENT_ID"],
  ["pocketid/brique_user", "client_secret", "BRICK_CLIENT_SECRET"],
  ["resend", "smtp_host", "SMTP_HOST"],
  ["resend", "smtp_port", "SMTP_PORT"],
  ["resend", "smtp_user", "SMTP_USER"],
  ["resend", "api_key", "SMTP_PASS"],
  ["resend", "smtp_secure", "SMTP_SECURE"],
  ["resend", "smtp_from", "SMTP_FROM"],
  ["github-app", "app_id", "FEEDBACK_GITHUB_APP_ID"],
  ["github-app", "private_key", "FEEDBACK_GITHUB_PRIVATE_KEY"],
  ["github-app", "installation_id", "FEEDBACK_GITHUB_INSTALLATION_ID"],
  ["github-app", "repo", "FEEDBACK_GITHUB_REPO"],
  // OPTIONAL pre-backup snapshot hook (zerobyte webhook target). The 4th
  // element marks the mapping optional — NOT added to REQUIRED_ENVS: an
  // absent secret/santa/prod/backup entry leaves SNAPSHOT_HOOK_TOKEN unset,
  // which disables POST /api/v1/backup/snapshot (404, fail closed) and
  // never fails the boot.
  ["backup", "hook_secret", "SNAPSHOT_HOOK_TOKEN", true],
];

// Missing/empty values for these abort the boot (fail closed). The rest
// fall back to the app's config defaults when the vault leaves them empty.
export const REQUIRED_ENVS = [
  "APP_ORIGIN",
  "SESSION_SECRET",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "SMTP_HOST",
  "SMTP_PASS",
  "FEEDBACK_GITHUB_APP_ID",
  "FEEDBACK_GITHUB_PRIVATE_KEY",
  "FEEDBACK_GITHUB_INSTALLATION_ID",
];

export class VaultError extends Error {}

/** True when a full bootstrap pair is present; throws when only half is. */
export function bootstrapState(env) {
  const roleId = (env.BAO_ROLE_ID ?? "").trim();
  const secretId = (env.BAO_SECRET_ID ?? "").trim();
  if (roleId && secretId) return { enabled: true, roleId, secretId };
  if (roleId || secretId) {
    throw new VaultError(
      "Invalid config: BAO_ROLE_ID and BAO_SECRET_ID must be set together (or neither, for the env-file path).",
    );
  }
  return { enabled: false };
}

async function requestJson(addr, path, { method = "GET", token, body } = {}, fetchImpl = fetch) {
  let res;
  try {
    res = await fetchImpl(`${addr.replace(/\/+$/, "")}${path}`, {
      method,
      headers: {
        ...(token ? { "X-Vault-Token": token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    throw new VaultError(`Cannot reach OpenBao at ${addr}${path}: ${err.message}`);
  }
  if (!res.ok) {
    const err = new VaultError(`OpenBao ${method} ${path} failed with status ${res.status}.`);
    // Attach the HTTP status so callers can distinguish an absent KV entry
    // (404) from auth/network failures. Never used to weaken required reads.
    err.status = res.status;
    throw err;
  }
  try {
    return await res.json();
  } catch (err) {
    // A 200 with a non-JSON body (proxy error page, corrupt response) must
    // surface as a VaultError naming the path, not a raw SyntaxError —
    // failure classification in fetchKvSub relies on VaultError instances.
    throw new VaultError(`OpenBao ${method} ${path} returned a non-JSON body: ${err.message}`);
  }
}

/** AppRole login → client token. */
export async function approleLogin(addr, roleId, secretId, fetchImpl = fetch) {
  const data = await requestJson(
    addr,
    "/v1/auth/approle/login",
    { method: "POST", body: { role_id: roleId, secret_id: secretId } },
    fetchImpl,
  );
  const token = data?.auth?.client_token;
  if (!token) throw new VaultError("OpenBao AppRole login returned no client token.");
  return token;
}

/**
 * Read one KV v2 sub-path → its data map (values coerced to string).
 * With { optional: true }, an absent entry (KV 404 or empty envelope)
 * resolves to null instead of throwing — used for OPTIONAL mappings whose
 * absence must leave the target env unset, never fail the boot. A 403
 * (policy error) still throws: a silently unreadable vault must stay loud.
 */
export async function fetchKvSub(addr, token, mount, prefix, sub, fetchImpl = fetch, opts = {}) {
  let data;
  try {
    data = await requestJson(addr, `/v1/${mount}/data/${prefix}/${sub}`, { token }, fetchImpl);
  } catch (err) {
    if (opts.optional && err instanceof VaultError && err.status === 404) return null;
    throw err;
  }
  const fields = data?.data?.data;
  if (!fields || typeof fields !== "object") {
    if (opts.optional) return null;
    throw new VaultError(`OpenBao has no data at ${mount}/${prefix}/${sub}.`);
  }
  return fields;
}

/** Best-effort self-revoke (mirrors with-santa-dev: values are already in RAM). */
export async function revokeSelf(addr, token, fetchImpl = fetch) {
  try {
    await requestJson(addr, "/v1/auth/token/revoke-self", { method: "POST", token }, fetchImpl);
  } catch (err) {
    console.warn(`OpenBao token revoke failed (ignoring): ${err.message}`);
  }
}

/**
 * Fetch every mapped secret and return the env overlay (ENV name → value).
 * Throws VaultError when any required value is missing. Never includes
 * secret values in messages — names/paths only.
 */
export async function loadVaultEnv(env, fetchImpl = fetch) {
  const addr = (env.BAO_ADDR ?? "").trim() || DEFAULT_BAO_ADDR;
  const mount = (env.VAULT_KV_MOUNT ?? "").trim() || DEFAULT_KV_MOUNT;
  const prefix = (env.VAULT_PREFIX ?? "").trim() || DEFAULT_PREFIX;
  const { roleId, secretId } = bootstrapState(env);
  if (!roleId || !secretId) {
    throw new VaultError("BAO_ROLE_ID/BAO_SECRET_ID are required for the vault path.");
  }
  const token = await approleLogin(addr, roleId, secretId, fetchImpl);
  try {
    const overlay = {};
    const cache = new Map();
    // A sub-path is read as optional only when EVERY mapping pointing at it
    // is optional: an absent optional sub leaves its targets unset (endpoint
    // disabled), while an absent required sub still fails the boot.
    const requiredSubs = new Set(SECRET_MAP.filter((m) => !m[3]).map((m) => m[0]));
    for (const [sub, field, target] of SECRET_MAP) {
      if (!cache.has(sub)) {
        cache.set(
          sub,
          await fetchKvSub(addr, token, mount, prefix, sub, fetchImpl, {
            optional: !requiredSubs.has(sub),
          }),
        );
      }
      const fields = cache.get(sub);
      const raw = fields === null ? undefined : fields[field];
      const value = raw === undefined || raw === null ? "" : String(raw);
      if (value.trim() !== "") overlay[target] = value;
    }
    const missing = REQUIRED_ENVS.filter((name) => (overlay[name] ?? "").trim() === "");
    if (missing.length > 0) {
      throw new VaultError(
        `OpenBao did not provide required values for prod (${mount}/${prefix}): ${missing.join(", ")}.`,
      );
    }
    // Prod pins smtp delivery so a missing SMTP_HOST fails fast in the app
    // instead of silently not sending; an explicit EMAIL_MODE still wins.
    if (!(env.EMAIL_MODE ?? "").trim()) overlay.EMAIL_MODE = "smtp";
    console.info(`Loaded ${Object.keys(overlay).length} values from OpenBao (${mount}/${prefix}).`);
    return overlay;
  } finally {
    await revokeSelf(addr, token, fetchImpl);
  }
}

/** Exec the wrapped command. Forwards signals, propagates the exit code. */
export function execCommand(command, args, env) {
  const child = spawn(command, args, { stdio: "inherit", env });
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => child.kill(signal));
  }
  child.on("error", (err) => {
    console.error(`Failed to start ${command}: ${err.message}`);
    process.exit(1);
  });
  child.on("exit", (code, sig) => {
    if (sig) process.kill(process.pid, sig);
    else process.exit(code ?? 1);
  });
}

export async function run(argv, env) {
  const [command, ...args] = argv;
  if (!command) {
    console.error("Usage: prod-entrypoint.mjs <command> [args...]");
    process.exit(1);
  }
  const bootstrap = bootstrapState(env);
  if (!bootstrap.enabled) {
    console.info("No AppRole bootstrap credentials — passing through to the wrapped command.");
    execCommand(command, args, env);
    return;
  }
  const overlay = await loadVaultEnv(env);
  const childEnv = { ...env, ...overlay };
  // Vault mode is authoritative for mapped secrets: a target the vault did
  // not provide must not survive from the orchestrator env — a stale value
  // would silently re-enable a feature the vault says is off (e.g. an
  // optional SNAPSHOT_HOOK_TOKEN defeating the fail-closed contract). Same
  // class of concern as the SecretID scrub below.
  const mappedTargets = new Set(SECRET_MAP.map((m) => m[2]));
  for (const target of mappedTargets) {
    if (!(target in overlay)) delete childEnv[target];
  }
  // Bootstrap single-use credentials: the token is revoked, the SecretID
  // must not linger in the app's environment (docker inspect surface).
  delete childEnv.BAO_SECRET_ID;
  delete childEnv.BAO_TOKEN;
  execCommand(command, args, childEnv);
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    await run(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
