import { describe, expect, it } from 'vitest';
import { classifyUrl } from './policy';

const APP = 'http://127.0.0.1:47615';

describe('classifyUrl', () => {
  it('lo del propio origen se abre dentro de la app', () => {
    expect(classifyUrl(`${APP}/documents/abc/view`, APP)).toBe('app');
  });

  it('un blob del propio origen (evidencias) se abre dentro de la app', () => {
    expect(classifyUrl(`blob:${APP}/0f8c2a1e-1111-2222-3333-444455556666`, APP)).toBe('app');
  });

  it('las webs y los correos ajenos van al navegador del sistema', () => {
    expect(classifyUrl('https://github.com/gsanchezm', APP)).toBe('external');
    expect(classifyUrl('mailto:soporte@sigpro.test', APP)).toBe('external');
  });

  it('otro puerto en 127.0.0.1 no es la app', () => {
    expect(classifyUrl('http://127.0.0.1:3000/api/docs', APP)).toBe('external');
  });

  it('bloquea cualquier otro esquema y las URLs mal formadas', () => {
    expect(classifyUrl('file:///C:/Windows/System32/calc.exe', APP)).toBe('blocked');
    expect(classifyUrl('javascript:alert(1)', APP)).toBe('blocked');
    expect(classifyUrl('data:text/html,hola', APP)).toBe('blocked');
    expect(classifyUrl('no es una url', APP)).toBe('blocked');
  });
});
