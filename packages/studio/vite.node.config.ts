import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const entry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  // Private @floor/* packages are never published, so they are bundled in; every other dependency stays external.
  ssr: { noExternal: [/^@floor\//] },
  build: {
    ssr: true,
    target: "node22",
    outDir: "dist",
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: {
      input: { cli: entry("src/cli.ts"), "backend/index": entry("src/backend/index.ts"), protocol: entry("src/protocol.ts") },
      output: { format: "es", entryFileNames: "[name].js" },
    },
  },
});
