// Contra qué API trabaja la app de escritorio. Render es el de fábrica; el local sirve para desarrollar y para los specs.

export const SERVERS = {
  render: { label: 'Render', apiUrl: 'https://sigpro-api.onrender.com/api' },
  local: { label: 'Local', apiUrl: 'http://localhost:3000/api' },
} as const;

export type ServerId = keyof typeof SERVERS;

export interface Server {
  readonly id: ServerId | 'custom';
  readonly label: string;
  readonly apiUrl: string;
}

export const SERVER_IDS = Object.keys(SERVERS) as readonly ServerId[];

const isServerId = (value: unknown): value is ServerId => SERVER_IDS.some((id) => id === value);

const customServer = (value: string): Server => {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error(`SIGPRO_API_URL no es una URL http(s): ${value}`);
  return { id: 'custom', label: url.host, apiUrl: value.replace(/\/+$/, '') };
};

/** `override` es la variable `SIGPRO_API_URL`; `stored`, lo elegido en el menú la última vez. */
export const resolveServer = (override: string | undefined, stored: unknown): Server => {
  const forced = override?.trim();
  if (forced) return customServer(forced);
  const id: ServerId = isServerId(stored) ? stored : 'render';
  return { id, ...SERVERS[id] };
};

export const windowTitle = (server: Server): string => `SIGPRO — ${server.label}`;
