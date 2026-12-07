import { defineConfig } from '@playwright/test';

// App de escritorio (apps/desktop). Playwright la abre con `_electron` (sin navegador instalado ni Appium) y solo
// necesita la API: el build de la web va dentro de la app. Requiere antes `pnpm build` (genera apps/desktop/dist).
const CI = Boolean(process.env.CI);
const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3000/api';

export default defineConfig({
  testDir: './tests/electron',
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-electron' }]] : [['list']],
  outputDir: './test-results-electron',
  projects: [{ name: 'electron' }],
  webServer: [
    {
      command: CI ? 'pnpm --filter api start' : 'pnpm --filter api build && pnpm --filter api start',
      url: `${API_URL}/health`,
      reuseExistingServer: !CI,
      timeout: 120_000,
      stdout: 'ignore',
    },
  ],
});
