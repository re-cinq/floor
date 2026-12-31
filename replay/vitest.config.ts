import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    root: import.meta.dirname,
    include: ["**/*.replay.test.ts"],
    // The first step of a run near the ceiling seeds some 200 visits, reported one at a time, which on Postgres takes longer than a test's default.
    testTimeout: 60_000,
    globalSetup: ["../packages/store/src/test-databases.global.ts"],
  },
});
