import { SignJWT, jwtVerify } from "jose";

/** Cookie name for the session JWT (same-origin, httpOnly). */
const SESSION_COOKIE = "santa_session";

/** Session lifetime: 30 days, in seconds (cookie maxAge + JWT exp). */
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const SESSION_ISSUER = "secret-santa";
const SESSION_AUDIENCE = "secret-santa";

export function sessionCookieName(): string {
  return SESSION_COOKIE;
}

export async function signSession(secret: string, userId: string): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS)
    .sign(key);
}

export async function verifySession(secret: string, token: string): Promise<string | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      issuer: SESSION_ISSUER,
      audience: SESSION_AUDIENCE,
    });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    // Intentional: expired/forged tokens are routine auth failures, not errors.
    return null;
  }
}
