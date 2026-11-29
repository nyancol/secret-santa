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
