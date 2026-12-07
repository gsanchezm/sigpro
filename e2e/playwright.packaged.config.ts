import { defineConfig } from '@playwright/test';

// Humo de la app de escritorio ya empaquetada o instalada: no arranca ningún servidor (usa Render).
//   SIGPRO_DESKTOP_APP=<ejecutable> pnpm --filter @sigpro/e2e packaged
export default defineConfig({
  testDir: './tests/packaged',
  outputDir: 'test-results-packaged',
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 90_000 },
  reporter: [['list']],
});
