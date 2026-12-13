// Prove dell'app in un browser vero (Chromium), su un piccolo server locale.
// In locale: npm install, npx playwright install chromium, npm test
const { defineConfig } = require('@playwright/test');

const PORT = 8765;

module.exports = defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  timeout: 30000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    viewport: { width: 390, height: 844 },
    locale: 'it-IT',
    // il service worker metterebbe in cache le risposte e scavalcherebbe le finte risposte di Wikipedia
    serviceWorkers: 'block',
    trace: 'off',
  },
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});
