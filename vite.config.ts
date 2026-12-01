import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The web UI. In development Vite serves it on :5173 and forwards API calls to
// the Cubicle server on :4747. `npm run build` writes it to dist/web, which the
// server serves itself.
export default defineConfig({
  root: "src/web",
  publicDir: "public",
  plugins: [react()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:4747", "/mcp": "http://localhost:4747" },
  },
});
