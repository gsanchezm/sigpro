import { launchDesktop, nativeTitle, expect, test } from '../../support/electron';

// Humo de la app instalada (`SIGPRO_DESKTOP_APP`), tal como la recibe un alumno: sin variables de servidor, contra Render.
// Solo lee: no inicia sesión ni escribe en ningún tenant. Lo usa `desktop-builds.yml` antes de publicar una Release.
test('la app empaquetada abre la web y llega a la API de Render', async ({ userData }) => {
  expect(process.env.SIGPRO_DESKTOP_APP, 'SIGPRO_DESKTOP_APP = ruta del ejecutable').toBeTruthy();
  const { app, window } = await launchDesktop({ userData, apiUrl: null });

  expect(await app.evaluate(({ app: electron }) => electron.isPackaged)).toBe(true);
  const expectedVersion = process.env.SIGPRO_DESKTOP_VERSION;
  if (expectedVersion) expect(await app.evaluate(({ app: electron }) => electron.getVersion())).toBe(expectedVersion);

  await expect(window.getByRole('button', { name: 'Entrar' })).toBeVisible();
  expect(await nativeTitle(app)).toBe('SIGPRO — Render');
  // A través del servidor local de la app; Render puede tardar en despertar
  const health = await window.evaluate(async () => (await fetch('/api/health')).json() as Promise<{ status: string }>);
  expect(health.status).toBe('ok');

  await app.close();
});
