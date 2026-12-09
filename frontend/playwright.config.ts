import { defineConfig, devices } from "@playwright/test";

// Runs against a live stack: `docker compose up` (BASE_URL=http://localhost:8080)
// or the dev servers (API on :8000, `npm run dev` on :5173).
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  reporter: [["list"]],
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:5173", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
