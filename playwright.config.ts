import { defineConfig } from "@playwright/test";
import { HOSTED_PORT, HOSTED_URL, PORT } from "./test/e2e/ports.js";

// End-to-end test of the built app in demo mode: a real browser, the real
// server, the scripted team. Run `npm run build` and `npm run build:demo` first.

export default defineConfig({
  testDir: "test/e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Locally, use the installed Chrome; CI installs Playwright's Chromium.
    channel: process.env.CI ? undefined : "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `node dist/server/cli.js --demo --no-open --port ${PORT}`,
      url: `http://localhost:${PORT}/api/state`,
      reuseExistingServer: false,
      env: { CUBICLE_DEMO_STEP_MS: "120", CUBICLE_DEMO_MERGE_MS: "3000", CUBICLE_DEMO_REVIEW_MS: "1000" },
    },
    {
      // The hosted demo (what Vercel serves): static files, team in the browser.
      command: `npx vite preview --outDir ../../dist/demo --port ${HOSTED_PORT} --strictPort`,
      url: `${HOSTED_URL}/`,
      reuseExistingServer: false,
    },
  ],
});
