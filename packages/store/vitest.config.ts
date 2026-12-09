import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 20000,
    globalSetup: ["./src/test-databases.global.ts"],
    maxWorkers: 4,
  },
});
