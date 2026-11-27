import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outFile = path.join(os.tmpdir(), `ncauu-online-test-${process.pid}.mjs`);

try {
  await build({
    entryPoints: [path.join(rootDir, 'tests/online.test.ts')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    sourcemap: 'inline',
  });

  const res = spawnSync(process.execPath, [outFile], {
    stdio: 'inherit',
    cwd: rootDir,
  });
  process.exit(res.status ?? 1);
} finally {
  if (fs.existsSync(outFile)) {
    fs.unlinkSync(outFile);
  }
}
