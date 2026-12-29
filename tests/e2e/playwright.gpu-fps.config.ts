import path from "node:path";
import { defineConfig } from "@playwright/test";
import { browserExecutable } from "../../tools/browser.ts";

const root = path.resolve(import.meta.dirname, "../..");

export default defineConfig({
  testDir: "./specs",
  testMatch: "32-gpu-fps.spec.ts",
  timeout: 600_000,
  workers: 1,
  retries: 0,
  reporter: "list",
  outputDir: "./artifacts/gpu-fps/playwright",
  use: {
    baseURL: "http://127.0.0.1:5272",
    // No visible window by default. Playwright's `--headed` on the command line opens one when asked for explicitly.
    headless: true,
    deviceScaleFactor: 2,
    trace: "off",
    video: "off",
    screenshot: "off",
    launchOptions: {
      executablePath: browserExecutable(),
      args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=metal"],
    },
  },
  webServer: {
    command: `pnpm --dir ${JSON.stringify(path.join(root, "apps/web"))} exec vite preview --host 127.0.0.1 --port 5272 --strictPort`,
    url: "http://127.0.0.1:5272",
    reuseExistingServer: false,
  },
  projects: [
    // The window stays 960x600; the screen is a desktop one, because the app gives screens under 700 px the low tier.
    { name: "desktop", use: { viewport: { width: 960, height: 600 }, screen: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 412, height: 839 }, screen: { width: 412, height: 839 }, isMobile: true, hasTouch: true } },
  ],
});
