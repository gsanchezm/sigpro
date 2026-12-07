# SIGPRO de escritorio (Electron)

La app de escritorio (`apps/desktop`) lleva dentro **la misma web** y habla con **la API de Render**. Añade lo que solo existe en escritorio: menú nativo, ventanas, diálogo de guardar del sistema y elección de servidor.

## Instalarla

Los instaladores están en [Releases](https://github.com/gsanchezm/sigpro/releases), en **«SIGPRO escritorio»** (tag `desktop-vX.Y.Z`). No hay certificados de firma, así que el sistema avisa la primera vez.

| Sistema | Archivo | Al abrirla |
| --- | --- | --- |
| Windows 10/11 | `SIGPRO-windows-x64-setup.exe` | Se instala sin permisos de administrador. Si sale «Windows protegió su PC»: **Más información → Ejecutar de todas formas** |
| macOS | `SIGPRO-macos-arm64.dmg` (Apple Silicon) o `SIGPRO-macos-x64.dmg` (Intel) | Arrástrala a Aplicaciones. No está notarizada: `xattr -dr com.apple.quarantine /Applications/SIGPRO.app` (o Ajustes → Privacidad y seguridad → **Abrir igualmente**) |
| Linux x86_64 | `SIGPRO-linux-x86_64.AppImage` | `chmod +x SIGPRO-linux-x86_64.AppImage` y ejecutar. Si pide FUSE: `APPIMAGE_EXTRACT_AND_RUN=1 ./SIGPRO-linux-x86_64.AppImage` (o instala `libfuse2`; en Ubuntu 24.04, `libfuse2t64`) |

En Windows queda en `%LOCALAPPDATA%\Programs\sigpro-desktop\SIGPRO.exe`; en macOS el ejecutable es `/Applications/SIGPRO.app/Contents/MacOS/SIGPRO`.

## Abrirla desde el repositorio

```bash
pnpm install
pnpm desktop        # compila shared, web y la app, y la abre
pnpm desktop:dist   # genera el instalador de tu sistema en apps/desktop/release/
```

La primera vez, Electron descarga su binario (más de 100 MB).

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

**Automatizar la app instalada** (sin el repositorio): pasa a `_electron.launch` el ejecutable como `executablePath` y ningún argumento. Los specs de este repo lo hacen con `SIGPRO_DESKTOP_APP=<ejecutable>` (`pnpm e2e:electron` contra la API local, o `pnpm --filter @sigpro/e2e packaged` para el humo contra Render).

Ids del menú: `go-programs`, `go-verification`, `go-nc`, `go-documents`, `go-mission`, `go-profile`, `go-lab`, `server-render`, `server-local`, `server-custom` (solo con `SIGPRO_API_URL`) y `help-about`.

Dos trampas al lanzarla desde tu propio proyecto: pasa la ruta de la app **sin barra final** (en Windows, `…\desktop\` no arranca y no dice por qué), y usa una carpeta `SIGPRO_USER_DATA` temporal por test.

Appium (con sus drivers de Windows o macOS) solo haría falta para probar los elementos nativos tal como se ven: pulsar de verdad en la barra de menú o escribir en el diálogo de archivos.

## Cómo funciona

El proceso principal levanta un servidor en `127.0.0.1` que sirve el build de la web y reenvía `/api` y `/socket.io` a la API elegida. Para la página todo es el mismo origen: ni la web ni la API cambian (no hay CORS de por medio ni redespliegue) y las rutas son las de la web.

## Publicar una versión

```bash
gh workflow run desktop-builds.yml -f version=vX.Y.Z -f draft=true   # compila, instala y prueba en los tres sistemas
gh release edit desktop-vX.Y.Z --draft=false --latest=false          # tras revisar el borrador
```

Mientras exista un borrador con esa versión, relanzar falla al publicar: publícalo o bórralo antes. Sin `version` solo deja los instaladores como artefactos del run.

## Límites conocidos

- Sin certificados: Windows y macOS avisan la primera vez. No se actualiza sola: una versión nueva se descarga e instala otra vez.
- El reenvío a la API **no usa el proxy del sistema**: en una red que obligue a salir por un proxy HTTP, la app no llegará a Render aunque el navegador sí.
- El menú está solo en español (la web sí cambia a inglés).
- En Linux la app puede correr **sin el sandbox de Chromium**: el lanzador de la AppImage añade `--no-sandbox` si el sistema no permite *user namespaces* (con la restricción de Ubuntu 24.04 activa, abre igualmente), y la entrada de menú que lleva dentro (si se integra en el escritorio) lo pasa siempre. Solo carga su propia web; los enlaces externos van al navegador.
- Probada a fondo en Windows. En macOS (Apple Silicon e Intel) y Linux solo se ha comprobado en GitHub que cada instalador abre la pantalla de acceso y llega a la API; nadie la ha usado a mano, ni se ha visto el aviso del sistema al abrir un archivo descargado.
