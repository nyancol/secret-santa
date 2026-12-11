/** Host of the OIDC issuer URL for telemetry labels. Never throws. */
export function oidcIssuerHost(issuer: string): string {
  try {
    return new URL(issuer).host;
  } catch {
    return "unknown";
  }
}

/**
 * Path of the OIDC provider's account/profile page under the issuer origin.
 * PocketID (the IdP in use) serves the signed-in user's account page —
 * profile details, profile picture, passkeys — here (v2.x single "Account
 * settings" page; v3.x keeps the path with Profile as the default tab).
 */
const ACCOUNT_PAGE_PATH = "settings/account";

/**
 * URL of the OIDC provider's account/profile page for the signed-in user's
 * own session (see ACCOUNT_PAGE_PATH). The page rides the IdP session cookie
 * of the user's browser; an expired session simply shows PocketID's login.
 * Null when the issuer is unset/invalid or not http(s) (dev login without an
 * IdP). Never throws.
 */
export function oidcProfileUrl(issuer: string): string | null {
  if (!issuer.trim()) return null;
  try {
    const base = new URL(issuer);
    if (!["http:", "https:"].includes(base.protocol)) return null;
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    return new URL(ACCOUNT_PAGE_PATH, base).href;
  } catch {
    return null;
  }
}
