// Build de la app de escritorio:
//  1. la web, en `dist/web`, con la API relativa (`/api`, la reenvía el servidor local) y sin service worker;
//  2. el proceso principal de Electron en un solo archivo (`dist/main.cjs`): la app empaquetada no necesita node_modules.
// `@sigpro/shared` tiene que estar compilado: `pnpm build` o `pnpm desktop` desde la raíz lo hacen en orden.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(desktop, '..', 'web');
const vite = join(dirname(createRequire(join(web, 'package.json')).resolve('vite/package.json')), 'bin', 'vite.js');

const runInWeb = (script, args, env = {}) => {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: web, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

// El zip de `examples/` que enlaza /lab
runInWeb(join(web, 'scripts', 'zip-examples.mjs'), []);
runInWeb(vite, ['build', '--outDir', join(desktop, 'dist', 'web'), '--emptyOutDir'], { SIGPRO_TARGET: 'desktop', VITE_API_URL: '/api' });

await build({
  entryPoints: [join(desktop, 'src', 'main.ts')],
  outfile: join(desktop, 'dist', 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  logLevel: 'info',
});
