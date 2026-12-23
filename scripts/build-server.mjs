import { build } from 'esbuild';
import path from 'node:path';

const root = process.cwd();

await build({
  entryPoints: [path.join(root, 'server.ts')],
  outfile: path.join(root, 'server-bundle.mjs'),
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  packages: 'external',
  sourcemap: false,
  minify: false,
  logLevel: 'info',
});

console.log('Backend bundle created: server-bundle.mjs');
