import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const env = {
  APP_MODE: "test",
  TEST_DATA_DIR: ".data-e2e",
  TEST_PASSWORD: "e2e-test-pass-1",
  SESSION_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e-secret",
  NEXT_TELEMETRY_DISABLED: "1",
};

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", ...devices["Pixel 7"], locale: "ar-EG" },
  projects: [{ name: "mobile-chromium", use: {} }],
  webServer: {
    // fresh deterministic demo data for every run, then the real app
    command: `node -e "require('fs').rmSync('.next',{recursive:true,force:true})" && npx tsx scripts/reset-test-data.ts && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { ...(process.env as Record<string, string>), ...env },
  },
});
