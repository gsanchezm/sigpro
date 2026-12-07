# SIGPRO de escritorio (Electron)

La app de escritorio (`apps/desktop`) lleva dentro **la misma web** y habla con **la API de Render**. Añade lo que solo existe en escritorio: menú nativo, ventanas, diálogo de guardar del sistema y elección de servidor.

## Abrirla

```bash
pnpm install
pnpm desktop        # compila shared, web y la app, y la abre
```

La primera vez, Electron descarga su binario (más de 100 MB). Todavía **no hay instaladores**: se ejecuta desde el repositorio.

| Qué | Cómo |
| --- | --- |
| Servidor | Menú **Servidor**: Render (de fábrica) o Local (`http://localhost:3000/api`). Cambiarlo cierra la sesión y se recuerda |
| Tenant | Menú **Ir › Laboratorio**, el mismo selector que en la web |
| Sesión | Se conserva al cerrar si marcas «Mantener la sesión» |

| Variable de entorno | Para qué |
| --- | --- |
| `SIGPRO_API_URL` | Otra API (p. ej. la de tu cohorte). Manda sobre el menú |
| `SIGPRO_USER_DATA` | Otra carpeta de datos (ajustes y sesión): perfiles separados, tests |
| `SIGPRO_PORT` | Puerto del servidor local (por defecto 47615; si está ocupado usa otro y la sesión guardada no se ve) |

## Automatizarla con Playwright

Playwright automatiza Electron con `_electron`; **no hace falta Appium**. El soporte está marcado como experimental y no necesita descargar navegadores: usa el Chromium que Electron trae dentro. Las ventanas son objetos `Page` normales, así que los locators y las aserciones son los de la web.

Los specs de ejemplo están en [`e2e/tests/electron/`](../e2e/tests/electron/desktop.spec.ts) y los ayudantes (lanzar la app, menú, login) en [`e2e/support/electron.ts`](../e2e/support/electron.ts). Para ejecutarlos hace falta la API local:

```bash
docker compose up -d db && pnpm --filter api prisma:deploy
pnpm build
pnpm e2e:electron
```

Lo que cambia respecto a la web es el **proceso principal**: lo que dibuja el sistema operativo no está en el DOM y se controla con `app.evaluate`.

| Reto | Cómo se resuelve |
| --- | --- |
| Barra de menú | `Menu.getApplicationMenu().getMenuItemById('go-nc').click()` dentro de `app.evaluate` |
| Diálogo de guardar | Sustituirlo **antes** de descargar: `dialog.showSaveDialogSync = () => ruta`. Sin sustituirlo se abre el diálogo real y el test se queda esperando |
| «Acerca de» y otros avisos | Sustituir `dialog.showMessageBox` y mirar con qué se le llamó |
| Enlaces externos | Sustituir `shell.openExternal` |
| Documento en otra ventana | `app.waitForEvent('window')` (en la web era `context.waitForEvent('page')`) |
| `confirm()` de `/lab` y `/admin` | `window.on('dialog', …)`, igual que en el navegador |
| Título de la ventana (servidor) | `BrowserWindow.getAllWindows()[0].getTitle()` |

Ids del menú: `go-programs`, `go-verification`, `go-nc`, `go-documents`, `go-mission`, `go-profile`, `go-lab`, `server-render`, `server-local`, `server-custom` (solo con `SIGPRO_API_URL`) y `help-about`.

Dos trampas al lanzarla desde tu propio proyecto: pasa la ruta de la app **sin barra final** (en Windows, `…\desktop\` no arranca y no dice por qué), y usa una carpeta `SIGPRO_USER_DATA` temporal por test.

Appium (con sus drivers de Windows o macOS) solo haría falta para probar los elementos nativos tal como se ven: pulsar de verdad en la barra de menú o escribir en el diálogo de archivos.

## Cómo funciona

El proceso principal levanta un servidor en `127.0.0.1` que sirve el build de la web y reenvía `/api` y `/socket.io` a la API elegida. Para la página todo es el mismo origen: ni la web ni la API cambian (no hay CORS de por medio ni redespliegue) y las rutas son las de la web.

## Límites conocidos

- Sin instaladores ni Release todavía, y con el icono genérico de Electron.
- El reenvío a la API **no usa el proxy del sistema**: en una red que obligue a salir por un proxy HTTP, la app no llegará a Render aunque el navegador sí.
- El menú está solo en español (la web sí cambia a inglés).
- Probada en Windows. En macOS y Linux no se ha abierto en local.
