import { SignJWT, importPKCS8 } from "jose";
import { createPrivateKey } from "node:crypto";

export interface GithubAppCredentials {
  appId: string;
  privateKeyPem: string;
  installationId: string;
  repo: string;
}

export interface CreatedIssue {
  number: number;
  url: string;
}

export type FetchFn = typeof fetch;

function repoParts(repo: string): { owner: string; repo: string } {
  const [owner, name] = repo.split("/");
  if (!owner || !name) throw new Error("invalid repo");
  return { owner, repo: name };
}

function toPkcs8Pem(pem: string): string {
  const t = pem.trim();
  if (t.includes("BEGIN PRIVATE KEY")) return t;
  // GitHub generates PKCS#1 ("BEGIN RSA PRIVATE KEY"); jose needs PKCS#8.
  const key = createPrivateKey(t);
  const out = key.export({ type: "pkcs8", format: "pem" });
  return typeof out === "string" ? out : String(out);
}

export async function mintAppJwt(
  appId: string,
  privateKeyPem: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const key = await importPKCS8(toPkcs8Pem(privateKeyPem), "RS256");
  return new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuedAt(nowSec - 60)
    .setExpirationTime(nowSec + 9 * 60)
    .setIssuer(appId)
    .sign(key);
}

export async function getInstallationToken(
  creds: GithubAppCredentials,
  fetchFn: FetchFn = fetch,
  timeoutMs = 7000,
): Promise<string> {
  const jwt = await mintAppJwt(creds.appId, creds.privateKeyPem);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(
      `https://api.github.com/app/installations/${creds.installationId}/access_tokens`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        signal: ctrl.signal,
      },
    );
    if (!res.ok) throw new Error(`installation token ${res.status}`);
    const data = (await res.json()) as { token?: string };
    if (!data.token) throw new Error("installation token missing");
    return data.token;
  } finally {
    clearTimeout(timer);
  }
}

export interface IssueInput {
  title: string;
  body: string;
  labels: string[];
}

export async function createGithubIssue(
  creds: GithubAppCredentials,
  input: IssueInput,
  fetchFn: FetchFn = fetch,
  timeoutMs = 7000,
  tokenOverride?: string,
): Promise<CreatedIssue> {
  const { owner, repo } = repoParts(creds.repo);
  const token = tokenOverride ?? (await getInstallationToken(creds, fetchFn, timeoutMs));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(`https://api.github.com/repos/${owner}/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ title: input.title, body: input.body, labels: input.labels }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`create issue ${res.status}`);
    const data = (await res.json()) as { number?: number; html_url?: string };
    if (typeof data.number !== "number" || typeof data.html_url !== "string") {
      throw new Error("create issue bad payload");
    }
    return { number: data.number, url: data.html_url };
  } finally {
    clearTimeout(timer);
  }
}

export function buildBugBody(args: {
  observed: string;
  expected: string;
  repro: string;
  reporter: string;
}): string {
  return `## Observed behavior\n\n${args.observed}\n\n## Expected behavior\n\n${args.expected}\n\n## Reproduction steps\n\n${args.repro}\n\n---\n\n${args.reporter}\n`;
}

export function buildFeatureBody(args: {
  problem: string;
  done: string;
  reporter: string;
}): string {
  return `## Problem\n\n${args.problem}\n\n## Done looks like\n\n${args.done}\n\n---\n\n${args.reporter}\n`;
}

export function buildReporter(args: {
  displayName: string | null;
  userId: string;
  version: string;
}): string {
  return `### Reporter\n\n- user: ${args.displayName ?? args.userId}\n- app version: ${args.version}\n- at: ${new Date().toISOString()}\n`;
}
