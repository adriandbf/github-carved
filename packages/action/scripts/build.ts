/** Bundles the Action into <repo>/dist/index.js, which is committed. */
import { build } from 'esbuild';
import { join } from 'node:path';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');

await build({
  entryPoints: [join(import.meta.dirname, '..', 'src', 'main.ts')],
  outfile: join(REPO_ROOT, 'dist', 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  minify: true,
  legalComments: 'eof',
  // Some bundled CommonJS dependencies call require() for Node built-ins.
  banner: {
    js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
  },
});
