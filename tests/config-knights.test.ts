import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

/**
 * Regression test: the knight role must resolve against the PocketID
 * technical group `name` (`chovaliers`), not the friendly display name.
 * A wrong default here silently grants nobody the knight role, hiding the
 * Marketing button for every knight with zero errors in the logs.
 */
function testConfig(extra: Record<string, string> = {}) {
  const env = {
    ...process.env,
    NODE_ENV: "test",
    PORT: "32399",
    APP_ORIGIN: "http://localhost:32399",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    OIDC_ISSUER: "",
    OIDC_CLIENT_ID: "",
    ...extra,
  } as NodeJS.ProcessEnv;
  delete env.OIDC_KNIGHTS_GROUP;
  if ("OIDC_KNIGHTS_GROUP" in extra) {
    env.OIDC_KNIGHTS_GROUP = extra.OIDC_KNIGHTS_GROUP;
  }
  return loadConfig(env);
}

describe("knights group config", () => {
  it("defaults to the PocketID technical group name `chovaliers`", () => {
    expect(testConfig().oidcKnightsGroup).toBe("chovaliers");
  });

  it("honours an explicit OIDC_KNIGHTS_GROUP (trimmed)", () => {
    expect(testConfig({ OIDC_KNIGHTS_GROUP: "  custom-knights " }).oidcKnightsGroup).toBe(
      "custom-knights",
    );
  });

  it("falls back to the default when set to blank", () => {
    expect(testConfig({ OIDC_KNIGHTS_GROUP: "   " }).oidcKnightsGroup).toBe("chovaliers");
  });
});
