import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const outFile = path.resolve(rootDir, 'apps/miniprogram/miniprogram/lib/engine.js');
fs.mkdirSync(path.dirname(outFile), { recursive: true });

await esbuild.build({
  entryPoints: [path.resolve(rootDir, 'scripts/mp-engine-entry.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  target: ['es2018'],
  minify: true,
  outfile: outFile,
  alias: {
    '@lets-meet/core': path.resolve(rootDir, 'packages/core/src/index.ts'),
    '@lets-meet/city-data': path.resolve(rootDir, 'packages/city-data/src/index.ts'),
    '@lets-meet/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
  },
});

const stat = fs.statSync(outFile);
console.log(`[sync:mp] Bundled ${path.relative(rootDir, outFile)} (${(stat.size / 1024).toFixed(1)} KB)`);
