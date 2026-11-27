// Bundles the relay server into a single dependency-free ESM file so it can run
// on any Node >= 18 host (no TS loader, no node_modules upload).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
// Optional output dir override (e.g. `.deploy/server-dist` when packaging).
const outArg = process.argv[2];
const outDir = outArg ? path.resolve(rootDir, outArg) : path.join(rootDir, 'server-dist');

if (fs.existsSync(outDir)) {
  fs.rmSync(outDir, { recursive: true, force: true });
}

await build({
  entryPoints: [path.join(rootDir, 'server/start.ts')],
  outfile: path.join(outDir, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  minify: false,
  sourcemap: false,
  legalComments: 'none',
});

const outFile = path.join(outDir, 'index.mjs');
const size = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`[build:server] ${path.relative(rootDir, outFile)} (${size} kB)`);
