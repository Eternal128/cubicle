import { defineConfig } from "@playwright/test";

// End-to-end test of the built app in demo mode: a real browser, the real
// server, the scripted team. Run `npm run build` first.
const PORT = 4790;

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
  webServer: {
    command: `node dist/server/cli.js --demo --no-open --port ${PORT}`,
    url: `http://localhost:${PORT}/api/state`,
    reuseExistingServer: false,
    env: { CUBICLE_DEMO_STEP_MS: "120", CUBICLE_DEMO_MERGE_MS: "3000" },
  },
});
