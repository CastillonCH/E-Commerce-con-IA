import { defineConfig, devices } from "@playwright/test";

const PORT = 3200;
const MOCK_AI_PORT = 8099;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: `node tests/e2e/mock-ai-service.mjs`,
      url: `http://localhost:${MOCK_AI_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: { MOCK_AI_PORT: String(MOCK_AI_PORT) },
    },
    {
      command: `npm run build && npm run start -- -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        AUTH_SECRET: "e2e-test-only-secret-key-at-least-32-characters",
        DATABASE_URL:
          process.env.DATABASE_URL ??
          "postgresql://postgres:postgres@localhost:5432/novastore_db",
        // Apunta al mock de arriba — nunca al ai-service real en los E2E.
        AI_SERVICE_URL: `http://localhost:${MOCK_AI_PORT}`,
        NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
      },
    },
  ],
});
