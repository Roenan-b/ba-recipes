import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests: pure TypeScript modules, run in Node.
export default defineConfig({
  // Same name as in vite.config.ts: the demo runs the real Worker.
  resolve: {
    alias: {
      "virtual:demo-worker": fileURLToPath(new URL("./src/worker/index.ts", import.meta.url)),
    },
  },
  test: {
    name: "unit",
    include: ["test/unit/**/*.test.ts"],
    environment: "node",
  },
});
