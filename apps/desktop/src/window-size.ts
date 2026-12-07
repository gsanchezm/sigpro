export interface Size {
  readonly width: number;
  readonly height: number;
}

// 1440 × 900 es la referencia del diseño (la de los specs de la web); a menos de 1366 px la tabla de Programas desborda
const REFERENCE: Size = { width: 1440, height: 900 };

/** Tamaño inicial de la ventana: el de referencia, sin salirse del área útil de la pantalla. */
export const windowSize = (workArea: Size): Size => ({
  width: Math.min(REFERENCE.width, workArea.width),
  height: Math.min(REFERENCE.height, workArea.height),
});
