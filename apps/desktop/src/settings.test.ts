import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSettings, writeSettings } from './settings';

let directory = '';

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'sigpro-settings-'));
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

describe('settings', () => {
  it('sin archivo devuelve ajustes vacíos', () => {
    expect(readSettings(join(directory, 'settings.json'))).toEqual({});
  });

  it('lee lo que se escribió, aunque la carpeta no existiera', () => {
    const file = join(directory, 'nueva', 'settings.json');
    writeSettings(file, { server: 'local' });
    expect(readSettings(file)).toEqual({ server: 'local' });
  });

  it('un archivo corrupto no impide arrancar', () => {
    const file = join(directory, 'settings.json');
    writeFileSync(file, '{ roto');
    expect(readSettings(file)).toEqual({});
    writeFileSync(file, '"solo una cadena"');
    expect(readSettings(file)).toEqual({});
  });
});
