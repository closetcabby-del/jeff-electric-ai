import { build } from 'esbuild';
await build({ entryPoints: ['web/app.js', 'web/app.css'], outdir: 'public', bundle: true, target: 'safari16.4', legalComments: 'eof' });
