import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 20000,
    globalSetup: ["./src/test-databases.global.ts", "../../scripts/test-tmpdir.mjs"],
    maxWorkers: 4,
  },
});
