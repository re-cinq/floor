import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./web/src", import.meta.url)),
      "@protocol": fileURLToPath(new URL("./src/protocol.ts", import.meta.url)),
    },
  },
  // Each page test starts a backend and fake agent processes of its own, and each worker uses more than one core, so half the cores keeps the machine from being oversubscribed.
  test: { setupFiles: ["./web/vitest.setup.ts"], environment: "node", css: { include: /(experiment|shell)\.module\.css$/, modules: { classNameStrategy: "non-scoped" } }, testTimeout: 20000, globalSetup: ["../../scripts/test-tmpdir.mjs"], maxWorkers: "50%", include: ["src/**/*.test.ts", "web/src/**/*.test.{ts,tsx}"] },
});
