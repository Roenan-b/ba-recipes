import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `npm run dev` serves the front end with hot reload and forwards /api to
// `wrangler dev` on port 8787. The Origin header is rewritten so the
// Worker's same-origin check (SEC-8) accepts requests from the dev server.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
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
});
