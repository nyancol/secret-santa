/** Host of the OIDC issuer URL for telemetry labels. Never throws. */
export function oidcIssuerHost(issuer: string): string {
  try {
    return new URL(issuer).host;
  } catch {
    return "unknown";
  }
}
