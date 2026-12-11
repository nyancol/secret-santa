/** Host of the OIDC issuer URL for telemetry labels. Never throws. */
export function oidcIssuerHost(issuer: string): string {
  try {
    return new URL(issuer).host;
  } catch {
    return "unknown";
  }
}

/**
 * URL of the OIDC provider's account/profile page for the signed-in user's
 * own session. PocketID (the IdP in use) serves the user account page —
 * profile details, profile picture, passkeys — at `<issuer>/settings/account`
 * (v2.x single "Account settings" page; v3.x keeps the path with Profile as
 * the default tab). The page rides the IdP session cookie of the user's
 * browser; an expired session simply shows PocketID's login. Null when the
 * issuer is unset (dev login without an IdP) or invalid. Never throws.
 */
export function oidcProfileUrl(issuer: string): string | null {
  if (!issuer.trim()) return null;
  try {
    return new URL("settings/account", issuer.endsWith("/") ? issuer : `${issuer}/`).href;
  } catch {
    return null;
  }
}
