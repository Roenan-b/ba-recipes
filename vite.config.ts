import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * GitHub Pages has no "send every address to the app" setting, but it shows
 * 404.html for any missing page. A copy of index.html there lets an address
 * like /ba-recipes/book open the app on reload or from a shared link.
 */
function pagesFallback(): Plugin {
  return {
    name: "pages-404-fallback",
    apply: "build",
    async writeBundle(options) {
      const dir = options.dir ?? "dist-demo";
      await copyFile(join(dir, "index.html"), join(dir, "404.html"));
    },
  };
}

// `npm run dev` serves the front end with hot reload and forwards /api to
// `wrangler dev` on port 8787. The Origin header is rewritten so the
// Worker's same-origin check (SEC-8) accepts requests from the dev server.
// `npm run build:demo` (mode "demo") makes the GitHub Pages demo instead:
// served from /ba-recipes/, with the Worker running inside the page (see
// src/app/demo). The real build (`npm run build`) does not include it.
export default defineConfig(({ mode }) => ({
  base: mode === "demo" ? "/ba-recipes/" : "/",
  plugins: mode === "demo" ? [react(), pagesFallback()] : [react()],
  resolve: {
    alias: {
      "virtual:demo-worker": fileURLToPath(new URL("./src/worker/index.ts", import.meta.url)),
    },
  },
  build: {
    outDir: mode === "demo" ? "dist-demo" : "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022",
    // The PDF book code (pdf-lib and its font reader, about 1.1 MB) loads
    // only on the "Make a printed book" screen, so its size is expected.
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
        configure(proxy) {
          proxy.on("proxyReq", (proxyReq) => {
            if (proxyReq.getHeader("origin")) proxyReq.setHeader("origin", "http://localhost:8787");
          });
        },
      },
    },
  },
}));
