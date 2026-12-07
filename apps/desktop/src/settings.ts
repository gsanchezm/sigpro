import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Ajustes que sobreviven entre arranques (`settings.json` en la carpeta de datos de la app). */
export interface Settings {
  readonly server?: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const readSettings = (file: string): Settings => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf-8'));
    return isRecord(parsed) ? parsed : {};
  } catch {
    // sin archivo o corrupto: se arranca con los valores de fábrica
    return {};
  }
};

export const writeSettings = (file: string, settings: Settings): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(settings, null, 2));
};
