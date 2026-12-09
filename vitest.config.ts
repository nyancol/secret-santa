import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "**/.opencode/**", "**/.stitch/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "text-summary", "lcov"],
      exclude: [
        "**/*.d.ts",
        "**/node_modules/**",
        "**/dist/**",
        "coverage/**",
        "tests/**",
        // Frontend: exercised by targeted happy-dom UI tests (regression
        // tripwires), not by coverage thresholds. Without this, whichever
        // public/ modules a UI test happens to import would drag the global
        // gate around (e.g. profile.js/wishlist.js have no functional tests).
        "public/**",
        // Drizzle table declarations: builder callbacks only run on query
        // build. DDL itself is covered by the migration constraint test.
        "src/db/schema.ts",
      ],
      thresholds: {
        lines: 85,
        branches: 70,
        functions: 80,
        statements: 80,
      },
    },
  },
});
