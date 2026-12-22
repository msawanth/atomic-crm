import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  projects: [
    { name: "safemerge-sign-in", testMatch: /safemerge\.auth\.setup\.ts$/ },
    { name: "tests", testMatch: ["tests/generated/**/*.spec.ts"], dependencies: ["safemerge-sign-in"] },
  ],
  timeout: 60000,
  retries: 0,
  reporter: "list",
  // Spec files run in parallel across workers; tests inside one file stay in
  // order, so a file that logs in once and reuses the session still works.
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: process.env.BASE_URL ?? "https://atomic-crm-two-tau.vercel.app",
    headless: true,
    // A screenshot at the moment of failure is the fastest way to see why a
    // test broke — it travels into the dashboard and stays useful in the repo.
    screenshot: "only-on-failure",
  },
});
