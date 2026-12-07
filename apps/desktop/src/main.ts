// Proceso principal de SIGPRO escritorio: la misma web, servida por un servidor local que la conecta con la API elegida,
// más lo propio de una app de escritorio (menú, ventanas, diálogo de guardar). Aquí solo van los efectos; lo decidible
// está en servers.ts, policy.ts, menu.ts, settings.ts y local-server.ts, con sus tests.
import { join } from 'node:path';
import { BrowserWindow, Menu, app, dialog, screen, session, shell, type BrowserWindowConstructorOptions } from 'electron';
import { startLocalServer } from './local-server';
import { buildMenu, type MenuActions } from './menu';
import { classifyUrl, type UrlTarget } from './policy';
import { resolveServer, windowTitle, type ServerId } from './servers';
import { readSettings, writeSettings } from './settings';
import { windowSize } from './window-size';

const PREFERRED_PORT = 47615;
// Clave de la sesión en la web (apps/web/src/lib/storage.ts)
const SESSION_KEY = 'sigpro.session';

const WINDOW_OPTIONS: BrowserWindowConstructorOptions = {
  minWidth: 390,
  minHeight: 600,
  webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
};

// Antes de `ready`: otra carpeta de datos (la usan los specs para no tocar la de la persona)
if (process.env.SIGPRO_USER_DATA) app.setPath('userData', process.env.SIGPRO_USER_DATA);

const start = async (): Promise<void> => {
  const settingsFile = join(app.getPath('userData'), 'settings.json');
  let server = resolveServer(process.env.SIGPRO_API_URL, readSettings(settingsFile).server);
  const local = await startLocalServer({
    webRoot: join(__dirname, 'web'),
    apiUrl: () => server.apiUrl,
    preferredPort: Number(process.env.SIGPRO_PORT ?? PREFERRED_PORT),
  });

  // `screen` solo se puede usar con la app lista
  const windowOptions: BrowserWindowConstructorOptions = { ...WINDOW_OPTIONS, ...windowSize(screen.getPrimaryDisplay().workAreaSize) };

  const openOutside: Readonly<Record<UrlTarget, (url: string) => void>> = {
    app: () => undefined,
    external: (url) => void shell.openExternal(url),
    blocked: () => undefined,
  };

  // Vale para la ventana principal y para las que abra la web (el visor de documentos)
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      const target = classifyUrl(url, local.origin);
      if (target === 'app') return { action: 'allow', overrideBrowserWindowOptions: { ...windowOptions, title: windowTitle(server) } };
      openOutside[target](url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      const target = classifyUrl(url, local.origin);
      if (target === 'app') return;
      event.preventDefault();
      openOutside[target](url);
    });
  });

  // El título dice a qué servidor se está conectado; el `<title>` de la web no lo pisa
  app.on('browser-window-created', (_event, window) => {
    window.on('page-title-updated', (event) => {
      event.preventDefault();
      window.setTitle(windowTitle(server));
    });
  });

  // Diálogo de guardar desde el módulo `dialog` (y no el de Chromium): así un spec puede sustituirlo
  session.defaultSession.on('will-download', (event, item, contents) => {
    const options = { defaultPath: join(app.getPath('downloads'), item.getFilename()) };
    const owner = BrowserWindow.fromWebContents(contents);
    const target = owner ? dialog.showSaveDialogSync(owner, options) : dialog.showSaveDialogSync(options);
    if (!target) return event.preventDefault();
    item.setSavePath(target);
  });

  const createMainWindow = (path = '/'): BrowserWindow => {
    const window = new BrowserWindow({ ...windowOptions, title: windowTitle(server) });
    void window.loadURL(new URL(path, local.origin).href);
    return window;
  };

  let main = createMainWindow();

  const navigate = (path: string): void => {
    if (main.isDestroyed()) {
      main = createMainWindow(path);
      return;
    }
    main.focus();
    // Como un enlace de la web: React Router escucha `popstate` y no se recarga la página
    void main.webContents.executeJavaScript(
      `history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate'))`,
    );
  };

  const selectServer = async (id: ServerId): Promise<void> => {
    if (id === server.id) return;
    BrowserWindow.getAllWindows()
      .filter((window) => window !== main)
      .forEach((window) => window.close());
    if (main.isDestroyed()) main = createMainWindow('/login');
    // La sesión pertenece a la otra API: se descarta
    await main.webContents.executeJavaScript(`localStorage.removeItem('${SESSION_KEY}'); sessionStorage.removeItem('${SESSION_KEY}')`);
    writeSettings(settingsFile, { server: id });
    server = resolveServer(undefined, id);
    await main.loadURL(new URL('/login', local.origin).href);
    main.setTitle(windowTitle(server));
    applyMenu();
  };

  const about = (): void => {
    const options = {
      type: 'info' as const,
      title: 'Acerca de SIGPRO',
      message: `SIGPRO ${app.getVersion()}`,
      detail: `Laboratorio de pruebas para el curso Playwright + TypeScript.\nServidor: ${server.label}\n${server.apiUrl}`,
      buttons: ['Cerrar'],
    };
    void (main.isDestroyed() ? dialog.showMessageBox(options) : dialog.showMessageBox(main, options));
  };

  const actions: MenuActions = { navigate, selectServer: (id) => void selectServer(id), about };
  const applyMenu = (): void => Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenu(server, actions)));
  applyMenu();

  app.on('second-instance', () => {
    if (main.isDestroyed()) main = createMainWindow();
    if (main.isMinimized()) main.restore();
    main.focus();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) main = createMainWindow();
  });
};

const fail = (error: unknown): void => {
  dialog.showErrorBox('SIGPRO no pudo arrancar', error instanceof Error ? error.message : String(error));
  app.exit(1);
};

// En macOS la app sigue viva sin ventanas
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Una sola instancia por carpeta de datos: dos escribirían a la vez los mismos ajustes y la misma sesión
if (app.requestSingleInstanceLock()) void app.whenReady().then(start).catch(fail);
else app.quit();
