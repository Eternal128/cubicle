import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The web UI. In development Vite serves it on :5173 and forwards API calls to
// the Cubicle server on :4747. `npm run build` writes it to dist/web, which the
// server serves itself.
//
// The server only takes requests from its own page, so the proxy must leave the
// Host header as the browser sent it (Vite's short form rewrites it).
const server = { target: "http://localhost:4747", changeOrigin: false };

export default defineConfig({
  root: "src/web",
  publicDir: "public",
  plugins: [react()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": server, "/mcp": server },
  },
});
