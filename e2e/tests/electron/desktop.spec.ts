import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL, resetTenant } from '../../support/auth';
import { clickMenu, expect, launchDesktop, nativeTitle, signIn, test } from '../../support/electron';

// Humo de la app de escritorio (Electron). La web de dentro ya la cubren sus propios specs: aquí va lo que solo existe
// en escritorio — arranque, conexión con la API, menú nativo, ventanas, diálogos del sistema y lo que se recuerda.
const TENANT = 'alumno23';
const API_HOST = new URL(API_URL).host;

test.beforeAll(async ({ request }) => {
  await resetTenant(request, TENANT);
});

test('arranca en el acceso, dice a qué API apunta y no registra service worker', async ({ desktop: { app, window } }) => {
  await expect(window.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  expect(new URL(window.url()).hostname).toBe('127.0.0.1');
  expect(await nativeTitle(app)).toBe(`SIGPRO — ${API_HOST}`);
  expect(await window.evaluate(() => navigator.serviceWorker.getRegistrations().then((list) => list.length))).toBe(0);
  // La web no tiene acceso a Node
  expect(await window.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
});

test('inicia sesión, lee los programas de la API y el panel de misión queda en vivo', async ({ desktop: { app, window } }) => {
  await signIn(window, TENANT);
  await expect(window.getByTestId('programs-row-PRG-001')).toBeVisible();
  await clickMenu(app, 'go-mission');
  await expect(window.getByTestId('mission-connection')).toHaveAttribute('data-state', 'live');
});

test('el menú «Ir» navega sin recargar la página', async ({ desktop: { app, window } }) => {
  await signIn(window, TENANT);
  await window.evaluate(() => Object.assign(globalThis, { sinRecargar: true }));
  await clickMenu(app, 'go-verification');
  await expect(window.getByRole('heading', { name: 'Verificación', level: 1 })).toBeVisible();
  await clickMenu(app, 'go-nc');
  await expect(window).toHaveURL(/\/nc$/);
  expect(await window.evaluate(() => (globalThis as { sinRecargar?: boolean }).sinRecargar)).toBe(true);
});

test('exportar CSV pide destino con el diálogo del sistema y guarda ahí', async ({ desktop: { app, window }, userData }) => {
  const target = join(userData, 'exportado.csv');
  await app.evaluate(({ dialog }, filePath) => {
    const asked: string[] = [];
    Object.assign(globalThis, { asked });
    dialog.showSaveDialogSync = ((...args: unknown[]) => {
      asked.push((args.at(-1) as { defaultPath: string }).defaultPath);
      return filePath;
    }) as typeof dialog.showSaveDialogSync;
  }, target);

  await signIn(window, TENANT);
  await window.getByRole('button', { name: 'Exportar CSV' }).click();

  await expect.poll(() => (existsSync(target) ? readFileSync(target, 'utf8') : '')).toContain('PRG-001');
  const asked = await app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('sigpro-programas.csv');
});

test('el documento «en nueva pestaña» se abre en otra ventana de la app, con la misma sesión', async ({ desktop: { app, window } }) => {
  await signIn(window, TENANT, { remember: true });
  await clickMenu(app, 'go-documents');
  await window.getByRole('link', { name: 'DOC-001' }).click();
  const [viewer] = await Promise.all([app.waitForEvent('window'), window.getByRole('link', { name: 'Abrir en nueva pestaña' }).click()]);
  await expect(viewer).toHaveURL(/\/documents\/DOC-001\/view/);
  await expect(viewer.getByText('DOC-001').first()).toBeVisible();
  expect(app.windows()).toHaveLength(2);
});

test('los confirm de la web se atienden con page.on(dialog), como en el navegador', async ({ desktop: { window } }) => {
  window.once('dialog', (dialog) => void dialog.dismiss());
  expect(await window.evaluate(() => globalThis.confirm('¿Restablecer?'))).toBe(false);
  window.once('dialog', (dialog) => void dialog.accept());
  expect(await window.evaluate(() => globalThis.confirm('¿Restablecer?'))).toBe(true);
});

test('un enlace externo va al navegador del sistema, no a una ventana de la app', async ({ desktop: { app, window } }) => {
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    shell.openExternal = (url) => Promise.resolve(void opened.push(url));
  });
  await window.evaluate(() => void globalThis.window.open('https://example.com/ayuda'));
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(['https://example.com/ayuda']);
  expect(app.windows()).toHaveLength(1);
});

test('«Acerca de» muestra la versión y el servidor', async ({ desktop: { app } }) => {
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = ((...args: unknown[]) => {
      Object.assign(globalThis, { about: args.at(-1) });
      return Promise.resolve({ response: 0, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });
  await clickMenu(app, 'help-about');
  const about = await app.evaluate(() => (globalThis as unknown as { about: { message: string; detail: string } }).about);
  expect(about.message).toMatch(/^SIGPRO \d+\.\d+\.\d+$/);
  expect(about.detail).toContain(API_URL);
});

test('con la sesión mantenida, al cerrar y abrir sigue dentro', async ({ userData }) => {
  const first = await launchDesktop({ userData });
  await signIn(first.window, TENANT, { remember: true });
  await first.app.close();

  const second = await launchDesktop({ userData });
  await expect(second.window.getByRole('heading', { name: 'Programas', level: 1 })).toBeVisible();
  await second.app.close();
});

test('cambiar de servidor en el menú cierra la sesión y se recuerda', async ({ userData }) => {
  test.skip(API_URL !== 'http://localhost:3000/api', 'El servidor «Local» del menú es localhost:3000');
  const settings = join(userData, 'settings.json');
  writeFileSync(settings, JSON.stringify({ server: 'local' }));
  const { app, window } = await launchDesktop({ userData, apiUrl: null });
  expect(await nativeTitle(app)).toBe('SIGPRO — Local');
  await signIn(window, TENANT, { remember: true });

  // Las comprobaciones no dependen de que Render responda: solo de lo que hace la app
  await clickMenu(app, 'server-render');
  await expect.poll(() => nativeTitle(app)).toBe('SIGPRO — Render');
  await expect(window).toHaveURL(/\/login/);
  expect(await window.evaluate(() => localStorage.getItem('sigpro.session'))).toBeNull();
  expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual({ server: 'render' });

  await clickMenu(app, 'server-local');
  await expect.poll(() => nativeTitle(app)).toBe('SIGPRO — Local');
  await signIn(window, TENANT);
  await app.close();
});
