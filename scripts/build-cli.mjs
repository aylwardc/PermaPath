// Bundles cli/permapath.mjs (and the editor modules it uses) into one file,
// dist/cli.mjs, that runs anywhere with Node 22+ and nothing else installed.
// (A copy was once served for download; it no longer is. `npx permapath` is
// the same tool.) The editor: https://tools.christopheraylward.com/permapath/
import { build } from 'esbuild';
import fs from 'node:fs';

export async function buildCli() {
  await build({
    entryPoints: ['cli/permapath.mjs'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    banner: { js: `// PermaPath CLI, bundled ${new Date().toISOString().slice(0, 10)}. https://tools.christopheraylward.com/permapath/ Requires Node.js 22+. Run: node cli.mjs help\n// Includes QR Code Generator for JavaScript, Copyright (c) 2009 Kazuhiko Arase, MIT license.` },
    outfile: 'dist/cli.mjs',
  });
  return fs.statSync('dist/cli.mjs').size;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(`dist/cli.mjs: ${(await buildCli()) / 1024 | 0} KiB`);
}
