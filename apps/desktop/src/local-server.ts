// Servidor HTTP en 127.0.0.1 dentro del proceso principal: sirve el build de la web y reenvía `/api` y `/socket.io`
// a la API elegida, como el proxy de Vite. Para la página todo es mismo origen, así que la web y la API no cambian
// (ni CORS ni redespliegue de Render) y las rutas del BrowserRouter funcionan igual que en el navegador.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import {
  STATUS_CODES,
  createServer,
  request as httpRequest,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type RequestOptions,
  type Server,
  type ServerResponse,
} from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import type { Duplex } from 'node:stream';

export interface LocalServerOptions {
  /** Carpeta con el build de la web. */
  readonly webRoot: string;
  /** URL de la API (`https://host/api`). Se lee en cada petición: cambiar de servidor no exige reiniciar. */
  readonly apiUrl: () => string;
  /** Puerto fijo si está libre: el origen estable conserva la sesión y el tema entre arranques. */
  readonly preferredPort?: number;
}

export interface LocalServer {
  readonly origin: string;
  readonly close: () => Promise<void>;
}

const HOST = '127.0.0.1';

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.zip', 'application/zip'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

const isApiPath = (path: string): boolean => /^\/(api|socket\.io)(\/|\?|$)/.test(path);

/** Cabeceras que no se reenvían: las del salto y las que delatan el origen local (activarían el filtro CORS). */
const DROPPED_REQUEST_HEADERS: ReadonlySet<string> = new Set(['host', 'origin', 'referer', 'connection', 'keep-alive']);
const DROPPED_RESPONSE_HEADERS: ReadonlySet<string> = new Set(['connection', 'keep-alive', 'transfer-encoding']);

const without = (headers: IncomingHttpHeaders, dropped: ReadonlySet<string>): OutgoingHttpHeaders =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !dropped.has(name)));

/** Petición a la API equivalente a la que llegó. `/api/x` va bajo la ruta de `apiUrl`; `/socket.io`, a su origen. */
const forward = (incoming: IncomingMessage, apiUrl: string, overrides: RequestOptions = {}): ClientRequest => {
  const api = new URL(apiUrl);
  const path = incoming.url ?? '/';
  const target = path.startsWith('/socket.io') ? path : `${api.pathname.replace(/\/+$/, '')}${path.slice('/api'.length)}`;
  const options: RequestOptions = {
    protocol: api.protocol,
    hostname: api.hostname,
    port: api.port,
    path: target,
    method: incoming.method,
    ...overrides,
    headers: { ...without(incoming.headers, DROPPED_REQUEST_HEADERS), ...(overrides.headers as OutgoingHttpHeaders | undefined), host: api.host },
  };
  return api.protocol === 'https:' ? httpsRequest(options) : httpRequest(options);
};

/** Métodos sin cuerpo y sin efectos: se pueden repetir. */
const REPEATABLE: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

const proxy = (incoming: IncomingMessage, response: ServerResponse, apiUrl: string, retried = false): void => {
  const repeatable = REPEATABLE.has(incoming.method ?? '');
  // Las lecturas reutilizan conexión (sin saludo TLS en cada una). Lo que escribe y los reintentos van en una nueva:
  // la reutilizada puede estar ya cerrada por la API, y un alta no se puede repetir a ciegas
  const outgoing = forward(incoming, apiUrl, repeatable && !retried ? {} : { agent: false });
  outgoing.on('response', (upstream) => {
    response.writeHead(upstream.statusCode ?? 502, without(upstream.headers, DROPPED_RESPONSE_HEADERS));
    upstream.pipe(response);
  });
  outgoing.on('error', () => {
    if (outgoing.reusedSocket && !response.headersSent && !response.destroyed) return proxy(incoming, response, apiUrl, true);
    // API caída: se corta la conexión y la web muestra su aviso de red, como en el navegador
    response.destroy();
  });
  // Si quien pidió se va antes de recibir la respuesta, se abandona también la petición a la API
  response.once('close', () => {
    if (!response.writableFinished) outgoing.destroy();
  });
  if (repeatable) outgoing.end();
  else incoming.pipe(outgoing);
};

const rawHeaders = (response: IncomingMessage): string =>
  response.rawHeaders.reduce((lines, value, index) => `${lines}${value}${index % 2 === 0 ? ': ' : '\r\n'}`, '');

const proxyUpgrade = (incoming: IncomingMessage, client: Duplex, head: Buffer, apiUrl: string): void => {
  const outgoing = forward(incoming, apiUrl, { headers: { connection: 'Upgrade' } });
  outgoing.on('upgrade', (response, upstream, upstreamHead) => {
    client.write(`HTTP/1.1 101 ${STATUS_CODES[101]}\r\n${rawHeaders(response)}\r\n`);
    if (upstreamHead.length > 0) client.write(upstreamHead);
    if (head.length > 0) upstream.write(head);
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    client.on('close', () => upstream.destroy());
    upstream.pipe(client).pipe(upstream);
  });
  // La API contestó sin aceptar el upgrade, o no se pudo llegar a ella
  outgoing.on('response', () => client.destroy());
  outgoing.on('error', () => client.destroy());
  outgoing.end();
};

const isFile = (path: string): Promise<boolean> =>
  stat(path).then(
    (found) => found.isFile(),
    () => false,
  );

/** Archivo del build que pide la ruta, o `null` si no existe o cae fuera de la carpeta. */
const resolveAsset = async (webRoot: string, pathname: string): Promise<string | null> => {
  const candidate = resolve(webRoot, `.${pathname}`);
  if (!candidate.startsWith(`${webRoot}${sep}`)) return null;
  return (await isFile(candidate)) ? candidate : null;
};

const decodePath = (url: string): string | null => {
  try {
    return decodeURIComponent(new URL(url, `http://${HOST}`).pathname);
  } catch {
    return null;
  }
};

const sendFile = (file: string, response: ServerResponse): void => {
  // Sin caché: al actualizar la app no puede quedar un build anterior en la carpeta de datos
  response.writeHead(200, { 'content-type': CONTENT_TYPES.get(extname(file)) ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  createReadStream(file).pipe(response);
};

const serveStatic = async (incoming: IncomingMessage, response: ServerResponse, webRoot: string): Promise<void> => {
  const pathname = decodePath(incoming.url ?? '/');
  if (pathname === null) return void response.writeHead(400).end();
  const asset = await resolveAsset(webRoot, pathname);
  if (asset) return sendFile(asset, response);
  // Navegación a una ruta de la app (BrowserRouter): la resuelve la web
  if (incoming.headers.accept?.includes('text/html')) return sendFile(join(webRoot, 'index.html'), response);
  response.writeHead(404).end();
};

const listen = (server: Server, port: number): Promise<number> =>
  new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, HOST, () => {
      server.removeListener('error', fail);
      done((server.address() as AddressInfo).port);
    });
  });

export const startLocalServer = async ({ webRoot, apiUrl, preferredPort = 0 }: LocalServerOptions): Promise<LocalServer> => {
  const root = resolve(webRoot);
  const sockets = new Set<Socket>();
  let authority = '';

  // Solo se atiende a quien pide por 127.0.0.1:<puerto>: una web ajena que apunte su dominio aquí queda fuera
  const isOwnHost = (incoming: IncomingMessage): boolean => incoming.headers.host === authority;

  const server = createServer((incoming, response) => {
    if (!isOwnHost(incoming)) return void response.writeHead(421).end();
    if (isApiPath(incoming.url ?? '/')) return proxy(incoming, response, apiUrl());
    void serveStatic(incoming, response, root);
  });
  server.on('upgrade', (incoming: IncomingMessage, client: Duplex, head: Buffer) => {
    if (!isOwnHost(incoming) || !isApiPath(incoming.url ?? '/')) return void client.destroy();
    proxyUpgrade(incoming, client, head, apiUrl());
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  const port = await listen(server, preferredPort).catch(() => listen(server, 0));
  authority = `${HOST}:${port}`;

  return {
    origin: `http://${authority}`,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        sockets.forEach((socket) => socket.destroy());
      }),
  };
};
