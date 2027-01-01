import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:8080",
    channel: "chrome",
    headless: true,
    ignoreHTTPSErrors: true,
    actionTimeout: 15_000,
  },
});
