import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from './local-server';

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

interface Reply {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

const listen = (server: Server, port = 0): Promise<number> =>
  new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

const close = (server: Server): Promise<void> => new Promise((resolve) => server.close(() => resolve()));

const read = async (message: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of message) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
};

/** Petición «a pelo»: permite fijar Host y Origin y mandar rutas sin normalizar. */
const call = (origin: string, path: string, options: { method?: string; headers?: OutgoingHttpHeaders; body?: string } = {}): Promise<Reply> =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(origin);
    const outgoing = request({ hostname, port, path, method: options.method ?? 'GET', headers: options.headers, agent: false }, (response) => {
      void read(response).then((body) => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }), reject);
    });
    outgoing.on('error', reject);
    outgoing.end(options.body);
  });

const seen: Seen[] = [];
const upstreamSockets: Socket[] = [];
let upstream: Server;
let upstreamUrl = '';
let directory = '';
let server: LocalServer;
let apiUrl = '';

beforeAll(async () => {
  upstream = createServer((req, res) => {
    void read(req).then((body) => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      res.writeHead(201, { 'content-type': 'application/json', 'x-upstream': 'yes' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  // Un «WebSocket» mínimo: acepta el upgrade y devuelve lo que recibe
  upstream.on('upgrade', (req, socket: Socket) => {
    seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: '' });
    upstreamSockets.push(socket);
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (data) => socket.write(`eco:${data.toString()}`));
  });
  upstreamUrl = `http://127.0.0.1:${await listen(upstream)}`;

  directory = mkdtempSync(join(tmpdir(), 'sigpro-web-'));
  const webRoot = join(directory, 'web');
  mkdirSync(join(webRoot, 'assets'), { recursive: true });
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>SIGPRO</title>');
  writeFileSync(join(webRoot, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(directory, 'secreto.txt'), 'fuera del build');

  server = await startLocalServer({ webRoot, apiUrl: () => apiUrl });
});

beforeEach(() => {
  seen.length = 0;
  apiUrl = `${upstreamUrl}/api`;
});

afterAll(async () => {
  await server.close();
  upstreamSockets.forEach((socket) => socket.destroy());
  await close(upstream);
  rmSync(directory, { recursive: true, force: true });
});

const HTML = { accept: 'text/html,application/xhtml+xml' };

describe('build de la web', () => {
  it('sirve un archivo con su tipo', async () => {
    const reply = await call(server.origin, '/assets/app.js');
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toContain('text/javascript');
    expect(reply.body).toBe('console.log(1)');
  });

  it('las rutas de la app devuelven index.html (BrowserRouter)', async () => {
    for (const path of ['/', '/programs/PRG-001', '/documents/abc/view?x=1']) {
      const reply = await call(server.origin, path, { headers: HTML });
      expect(reply.status).toBe(200);
      expect(reply.headers['content-type']).toContain('text/html');
      expect(reply.body).toContain('<title>SIGPRO</title>');
    }
  });

  it('un recurso que no existe es un 404, no el index', async () => {
    expect((await call(server.origin, '/assets/no-existe.js', { headers: { accept: '*/*' } })).status).toBe(404);
  });

  it('no sirve nada de fuera del build', async () => {
    for (const path of ['/..%2fsecreto.txt', '/assets/..%2f..%2fsecreto.txt', '/..%5csecreto.txt']) {
      expect((await call(server.origin, path)).body).not.toContain('fuera del build');
    }
  });

  it('rechaza una petición con un Host ajeno (DNS rebinding)', async () => {
    const reply = await call(server.origin, '/api/health', { headers: { host: 'atacante.example' } });
    expect(reply.status).toBe(421);
    expect(seen).toHaveLength(0);
  });
});

describe('reenvío a la API', () => {
  it('conserva método, ruta, query, cuerpo y cabeceras, y devuelve la respuesta tal cual', async () => {
    const reply = await call(server.origin, '/api/programs?status=active', {
      method: 'POST',
      headers: { authorization: 'Bearer tok', 'x-tenant': 'alumno07', 'content-type': 'application/json', 'content-length': '7' },
      body: '{"a":1}',
    });
    expect(reply.status).toBe(201);
    expect(reply.headers['x-upstream']).toBe('yes');
    expect(reply.body).toBe('{"ok":true}');
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/api/programs?status=active', body: '{"a":1}' });
    expect(seen[0]?.headers).toMatchObject({ authorization: 'Bearer tok', 'x-tenant': 'alumno07' });
  });

  it('quita Origin y Referer y pone el Host de la API: así no interviene CORS', async () => {
    await call(server.origin, '/api/health', { headers: { origin: server.origin, referer: `${server.origin}/login` } });
    expect(seen[0]?.headers.origin).toBeUndefined();
    expect(seen[0]?.headers.referer).toBeUndefined();
    expect(seen[0]?.headers.host).toBe(new URL(upstreamUrl).host);
  });

  it('respeta el prefijo de la URL de la API y cambia de destino sin reiniciar', async () => {
    apiUrl = `${upstreamUrl}/cohorte/api`;
    await call(server.origin, '/api/health');
    expect(seen[0]?.url).toBe('/cohorte/api/health');
  });

  it('con la API caída corta la conexión, como un fallo de red', async () => {
    const dead = createServer();
    const port = await listen(dead);
    await close(dead);
    apiUrl = `http://127.0.0.1:${port}/api`;
    await expect(call(server.origin, '/api/health')).rejects.toThrow();
  });

  it('no falla si la API ya había cerrado la conexión que se iba a reutilizar', async () => {
    // Una API que corta cada conexión en cuanto llega por ella una segunda petición (como una conexión caducada)
    const used = new WeakSet<Socket>();
    const impatient = createServer((req, res) => {
      if (used.has(req.socket)) return void req.socket.destroy();
      used.add(req.socket);
      void read(req).then((body) => res.end(`${req.method} ${body}`));
    });
    apiUrl = `http://127.0.0.1:${await listen(impatient)}/api`;

    expect((await call(server.origin, '/api/health')).body).toBe('GET ');
    expect((await call(server.origin, '/api/health')).body).toBe('GET ');
    // Un alta no se puede repetir a ciegas: tiene que llegar bien a la primera
    expect((await call(server.origin, '/api/programs', { method: 'POST', headers: { 'content-length': '2' }, body: '{}' })).body).toBe('POST {}');

    impatient.closeAllConnections();
    await close(impatient);
  });

  it('reenvía el WebSocket de Socket.IO en los dos sentidos y sin Origin', async () => {
    const echoed = await new Promise<string>((resolve, reject) => {
      const { hostname, port } = new URL(server.origin);
      const outgoing = request({ hostname, port, path: '/socket.io/?EIO=4&transport=websocket', headers: { connection: 'Upgrade', upgrade: 'websocket', origin: server.origin } });
      outgoing.on('error', reject);
      outgoing.on('upgrade', (_response, socket) => {
        socket.on('data', (data) => {
          resolve(data.toString());
          socket.destroy();
        });
        socket.write('hola');
      });
      outgoing.end();
    });
    expect(echoed).toBe('eco:hola');
    expect(seen[0]?.url).toBe('/socket.io/?EIO=4&transport=websocket');
    expect(seen[0]?.headers.origin).toBeUndefined();
  });
});

describe('puerto', () => {
  it('usa el preferido y, si está ocupado, otro libre (el origen estable conserva la sesión)', async () => {
    const probe = createServer();
    const preferred = await listen(probe);
    await close(probe);

    const first = await startLocalServer({ webRoot: join(directory, 'web'), apiUrl: () => apiUrl, preferredPort: preferred });
    const second = await startLocalServer({ webRoot: join(directory, 'web'), apiUrl: () => apiUrl, preferredPort: preferred });
    expect(first.origin).toBe(`http://127.0.0.1:${preferred}`);
    expect(second.origin).not.toBe(first.origin);
    await Promise.all([first.close(), second.close()]);
  });
});
