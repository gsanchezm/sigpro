import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { buildMenu, type MenuActions } from './menu';
import { resolveServer } from './servers';

const actions = (): MenuActions => ({ navigate: vi.fn(), selectServer: vi.fn(), about: vi.fn() });

const flatten = (items: readonly MenuItemConstructorOptions[]): readonly MenuItemConstructorOptions[] =>
  items.flatMap((item) => [item, ...flatten((item.submenu as MenuItemConstructorOptions[] | undefined) ?? [])]);

const byId = (template: readonly MenuItemConstructorOptions[], id: string): MenuItemConstructorOptions => {
  const found = flatten(template).find((item) => item.id === id);
  if (!found) throw new Error(`No hay elemento de menú con id ${id}`);
  return found;
};

const click = (item: MenuItemConstructorOptions): void => (item.click as () => void)();

describe('buildMenu', () => {
  const render = resolveServer(undefined, undefined);

  it('«Ir» lleva a cada sección con su ruta de la web', () => {
    const handlers = actions();
    const template = buildMenu(render, handlers);
    const paths = ['programs', 'verification', 'nc', 'documents', 'mission', 'profile', 'lab'];
    paths.forEach((path) => click(byId(template, `go-${path}`)));
    expect(vi.mocked(handlers.navigate).mock.calls.map(([path]) => path)).toEqual(paths.map((path) => `/${path}`));
  });

  it('marca el servidor en uso y permite cambiarlo', () => {
    const handlers = actions();
    const template = buildMenu(resolveServer(undefined, 'local'), handlers);
    expect(byId(template, 'server-local')).toMatchObject({ type: 'radio', checked: true, enabled: true });
    expect(byId(template, 'server-render')).toMatchObject({ type: 'radio', checked: false, enabled: true });
    click(byId(template, 'server-render'));
    expect(handlers.selectServer).toHaveBeenCalledWith('render');
  });

  it('con SIGPRO_API_URL no deja cambiar de servidor y dice cuál manda', () => {
    const template = buildMenu(resolveServer('http://127.0.0.1:3999/api', undefined), actions());
    expect(byId(template, 'server-render')).toMatchObject({ enabled: false, checked: false });
    expect(byId(template, 'server-local')).toMatchObject({ enabled: false, checked: false });
    expect(byId(template, 'server-custom')).toMatchObject({ checked: true, enabled: false, label: '127.0.0.1:3999 (SIGPRO_API_URL)' });
  });

  it('«Acerca de» abre el diálogo', () => {
    const handlers = actions();
    click(byId(buildMenu(render, handlers), 'help-about'));
    expect(handlers.about).toHaveBeenCalledOnce();
  });

  it('ningún id se repite', () => {
    const ids = flatten(buildMenu(render, actions())).flatMap((item) => (item.id ? [item.id] : []));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
