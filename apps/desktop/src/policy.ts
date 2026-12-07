// Qué hacer con una URL que la web quiere abrir o a la que quiere navegar.

/** `app`: dentro de SIGPRO; `external`: navegador del sistema; `blocked`: no se abre. */
export type UrlTarget = 'app' | 'external' | 'blocked';

const EXTERNAL_PROTOCOLS: readonly string[] = ['http:', 'https:', 'mailto:'];

export const classifyUrl = (url: string, appOrigin: string): UrlTarget => {
  if (!URL.canParse(url)) return 'blocked';
  const parsed = new URL(url);
  // `blob:http://127.0.0.1:47615/…` tiene como origen el de la página que lo creó
  if (parsed.origin === appOrigin) return 'app';
  return EXTERNAL_PROTOCOLS.includes(parsed.protocol) ? 'external' : 'blocked';
};
