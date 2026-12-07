// Menú nativo. Cada elemento propio lleva `id`: Playwright no puede hacer clic en la barra del sistema, así que los specs
// lo disparan desde el proceso principal con `Menu.getApplicationMenu().getMenuItemById(id).click()`.
import type { MenuItemConstructorOptions } from 'electron';
import { SERVERS, SERVER_IDS, type Server, type ServerId } from './servers';

export interface MenuActions {
  readonly navigate: (path: string) => void;
  readonly selectServer: (id: ServerId) => void;
  readonly about: () => void;
}

const SECTIONS = [
  { path: 'programs', label: 'Programas' },
  { path: 'verification', label: 'Verificación' },
  { path: 'nc', label: 'No conformidades' },
  { path: 'documents', label: 'Documentos' },
  { path: 'mission', label: 'Panel de misión' },
  { path: 'profile', label: 'Mi perfil' },
  { path: 'lab', label: 'Laboratorio (tenant y datos)' },
] as const;

const serverItems = (server: Server, actions: MenuActions): MenuItemConstructorOptions[] => {
  const forced = server.id === 'custom';
  const choices = SERVER_IDS.map<MenuItemConstructorOptions>((id) => ({
    id: `server-${id}`,
    label: SERVERS[id].label,
    type: 'radio',
    checked: server.id === id,
    enabled: !forced,
    click: () => actions.selectServer(id),
  }));
  if (!forced) return choices;
  return [...choices, { id: 'server-custom', label: `${server.label} (SIGPRO_API_URL)`, type: 'radio', checked: true, enabled: false }];
};

export const buildMenu = (server: Server, actions: MenuActions): MenuItemConstructorOptions[] => [
  { label: 'Archivo', submenu: [{ role: 'quit', label: 'Salir' }] },
  {
    label: 'Editar',
    submenu: [
      { role: 'undo', label: 'Deshacer' },
      { role: 'redo', label: 'Rehacer' },
      { type: 'separator' },
      { role: 'cut', label: 'Cortar' },
      { role: 'copy', label: 'Copiar' },
      { role: 'paste', label: 'Pegar' },
      { role: 'selectAll', label: 'Seleccionar todo' },
    ],
  },
  {
    label: 'Ir',
    submenu: SECTIONS.map(({ path, label }, index) => ({
      id: `go-${path}`,
      label,
      accelerator: `CmdOrCtrl+${index + 1}`,
      click: () => actions.navigate(`/${path}`),
    })),
  },
  { label: 'Servidor', submenu: serverItems(server, actions) },
  {
    label: 'Ver',
    submenu: [
      { role: 'reload', label: 'Recargar' },
      { role: 'resetZoom', label: 'Tamaño real' },
      { role: 'zoomIn', label: 'Ampliar' },
      { role: 'zoomOut', label: 'Reducir' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'Pantalla completa' },
      { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
    ],
  },
  { label: 'Ayuda', submenu: [{ id: 'help-about', label: 'Acerca de SIGPRO', click: () => actions.about() }] },
];
