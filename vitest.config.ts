import { defineConfig } from "vitest/config";

// Unit tests: pure TypeScript modules, run in Node.
export default defineConfig({
  test: {
    name: "unit",
    include: ["test/unit/**/*.test.ts"],
    environment: "node",
  },
});
