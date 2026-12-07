import { describe, expect, it } from 'vitest';
import { windowSize } from './window-size';

describe('windowSize', () => {
  it('en una pantalla grande abre al ancho de referencia del diseño', () => {
    expect(windowSize({ width: 1920, height: 1040 })).toEqual({ width: 1440, height: 900 });
  });

  it('en una pantalla pequeña no se sale de ella', () => {
    expect(windowSize({ width: 1536, height: 816 })).toEqual({ width: 1440, height: 816 });
    expect(windowSize({ width: 1280, height: 680 })).toEqual({ width: 1280, height: 680 });
  });
});
