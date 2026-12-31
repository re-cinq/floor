import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    root: import.meta.dirname,
    include: ["**/*.replay.test.ts"],
    globalSetup: ["../packages/store/src/test-databases.global.ts"],
  },
});
