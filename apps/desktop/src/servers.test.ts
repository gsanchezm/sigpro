import { describe, expect, it } from 'vitest';
import { resolveServer, windowTitle } from './servers';

describe('resolveServer', () => {
  it('usa Render si no hay nada guardado', () => {
    expect(resolveServer(undefined, undefined)).toEqual({ id: 'render', label: 'Render', apiUrl: 'https://sigpro-api.onrender.com/api' });
  });

  it('respeta el servidor guardado', () => {
    expect(resolveServer(undefined, 'local')).toEqual({ id: 'local', label: 'Local', apiUrl: 'http://localhost:3000/api' });
  });

  it('vuelve a Render si lo guardado no es un servidor conocido', () => {
    expect(resolveServer(undefined, 'toString').id).toBe('render');
    expect(resolveServer(undefined, 42).id).toBe('render');
  });

  it('SIGPRO_API_URL manda sobre lo guardado', () => {
    expect(resolveServer('http://127.0.0.1:3999/api/', 'local')).toEqual({ id: 'custom', label: '127.0.0.1:3999', apiUrl: 'http://127.0.0.1:3999/api' });
  });

  it('ignora una SIGPRO_API_URL en blanco', () => {
    expect(resolveServer('  ', 'local').id).toBe('local');
  });

  it('rechaza una SIGPRO_API_URL que no es http(s)', () => {
    expect(() => resolveServer('localhost:3000/api', undefined)).toThrow(/SIGPRO_API_URL/);
  });
});

describe('windowTitle', () => {
  it('dice a qué servidor está conectada la ventana', () => {
    expect(windowTitle(resolveServer(undefined, undefined))).toBe('SIGPRO — Render');
  });
});
