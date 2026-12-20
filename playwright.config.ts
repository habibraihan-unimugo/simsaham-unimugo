import { defineConfig } from "@playwright/test";

// Menjalankan build produksi web. Engine dinyalakan dan dimatikan oleh ujinya sendiri.
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    // Di Windows memakai Microsoft Edge bawaan; di sistem lain: npx playwright install chromium
    channel: process.env.PW_CHANNEL ?? (process.platform === "win32" ? "msedge" : undefined),
    viewport: { width: 1440, height: 1000 },
  },
  webServer: { command: "npm --prefix web run start", url: "http://localhost:3000/login", reuseExistingServer: true, timeout: 60_000 },
});
