import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].some((dir) => dir && existsSync(`/Microsoft/Edge/Application/msedge.exe`));

// Menguji build produksi web yang disajikan engine di runtime Cloudflare lokal. Engine dinyalakan
// dan dimatikan oleh ujinya sendiri.
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:8787",
    // Di Windows memakai Microsoft Edge, atau Chrome bila Edge tidak ada; di sistem lain: npx playwright install chromium
    channel: process.env.PW_CHANNEL ?? (process.platform === "win32" ? (edge ? "msedge" : "chrome") : undefined),
    viewport: { width: 1440, height: 1000 },
  },
});
