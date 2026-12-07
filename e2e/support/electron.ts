import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_URL, USERS } from './auth';

/** Carpeta de la app de escritorio (`pnpm build` deja ahí `dist/main.cjs` y `dist/web`). */
// Sin barra final: con `…\desktop\` Electron en Windows no carga la app y el arranque falla sin ningún mensaje
export const DESKTOP_DIR = fileURLToPath(new URL('../../apps/desktop', import.meta.url));

// El binario de Electron es dependencia de `apps/desktop`, no de este paquete
const electronBinary = (): string => createRequire(join(DESKTOP_DIR, 'package.json'))('electron') as string;

/** Qué abrir: con `SIGPRO_DESKTOP_APP`, el ejecutable ya instalado o empaquetado; sin ella, Electron con la carpeta del repo. */
const target = (): { executablePath: string; args: string[] } => {
  const packaged = process.env.SIGPRO_DESKTOP_APP;
  return packaged ? { executablePath: packaged, args: [] } : { executablePath: electronBinary(), args: [DESKTOP_DIR] };
};

// Puerto propio de los specs: no choca con una app abierta a mano y mantiene el mismo origen al reabrir
const TEST_PORT = '47616';

export interface LaunchOptions {
  /** Carpeta de datos (ajustes, sesión). Reutilizarla simula cerrar y volver a abrir la app. */
  readonly userData: string;
  /** `null`: sin `SIGPRO_API_URL`, la app usa lo elegido en el menú Servidor (de fábrica, Render). */
  readonly apiUrl?: string | null;
}

export const launchDesktop = async ({ userData, apiUrl = API_URL }: LaunchOptions): Promise<{ app: ElectronApplication; window: Page }> => {
  const inherited = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const { SIGPRO_API_URL: _ignored, ...env } = inherited;
  const app = await _electron.launch({
    ...target(),
    env: { ...env, SIGPRO_USER_DATA: userData, SIGPRO_PORT: TEST_PORT, ...(apiUrl ? { SIGPRO_API_URL: apiUrl } : {}) },
  });
  const window = await app.firstWindow();
  // La app abre al tamaño que quepa en la pantalla; por debajo de 1024 px la web cambia al diseño móvil
  await window.setViewportSize({ width: 1440, height: 900 });
  return { app, window };
};

/** La barra de menú es del sistema operativo y no está en el DOM: se dispara desde el proceso principal. */
export const clickMenu = (app: ElectronApplication, id: string): Promise<void> =>
  app.evaluate(({ Menu }, itemId) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(itemId);
    if (!item) throw new Error(`No hay elemento de menú «${itemId}»`);
    item.click();
  }, id);

export const nativeTitle = (app: ElectronApplication): Promise<string> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle() ?? '');

/** Login por la pantalla (gestor: sin MFA), eligiendo el tenant con `?tenant=` como en la web. */
export const signIn = async (window: Page, tenant: string, options: { remember?: boolean } = {}): Promise<void> => {
  await window.goto(new URL(`/login?tenant=${tenant}`, window.url()).href);
  await window.getByLabel('Correo electrónico').fill(USERS.program_manager.email);
  await window.getByLabel('Contraseña', { exact: true }).fill(USERS.program_manager.password);
  if (options.remember) await window.getByTestId('login-remember').check();
  await window.getByRole('button', { name: 'Entrar' }).click();
  await expect(window.getByRole('heading', { name: 'Programas', level: 1 })).toBeVisible();
};

interface Fixtures {
  readonly userData: string;
  readonly desktop: { readonly app: ElectronApplication; readonly window: Page };
}

/** `desktop`: la app recién abierta contra la API local, con una carpeta de datos vacía. */
export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright exige el patrón de objeto aunque no se use ningún fixture
  userData: async ({}, use) => {
    const directory = mkdtempSync(join(tmpdir(), 'sigpro-desktop-'));
    await use(directory);
    // Windows puede tardar en soltar los archivos de la app recién cerrada
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  },
  desktop: async ({ userData }, use) => {
    const desktop = await launchDesktop({ userData });
    await use(desktop);
    await desktop.app.close();
  },
});

export { expect };
