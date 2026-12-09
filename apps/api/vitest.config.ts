import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 20000,
    globalSetup: ["./src/test-databases.global.ts", "../../scripts/test-tmpdir.mjs"],
    maxWorkers: 4,
    // The wire contract is checked by the compiler, not at runtime: without this, *.test-d.ts is collected and runs nothing.
    typecheck: { enabled: true, include: ["src/**/*.test-d.ts"] },
  },
});
