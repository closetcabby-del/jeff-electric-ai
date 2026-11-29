import { build } from 'esbuild';
import './build.js';

await build({
  entryPoints: ['neon/index.js'],
  outfile: 'dist/neon/index.mjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  loader: { '.png': 'binary' },
  // Some CommonJS dependencies load Node built-ins with require().
  banner: { js: "import { createRequire as createNodeRequire } from 'node:module'; const require = createNodeRequire(import.meta.url);" },
});
