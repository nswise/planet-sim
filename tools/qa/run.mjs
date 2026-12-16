// QA runner: bundles a QA test with esbuild (the same way the engine is built)
// and runs it in Node.
//
//   node tools/qa/run.mjs terrain            -> tools/qa/terrain-checks.js
//   node tools/qa/run.mjs terrain --quick    (fewer samples, ~1 min once the map is cached)
//
// The bundle goes to tools/qa/.cache/ (ignored by git). The world map for the
// seed is built once (a few minutes) and cached there too.
import { build } from 'esbuild';
import { spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tests = { terrain: 'terrain-checks.js', forest: 'find-forest.js' };
const [name = 'terrain', ...rest] = process.argv.slice(2);
if (!tests[name]) { console.error(`unknown test "${name}"; known: ${Object.keys(tests).join(', ')}`); process.exit(2); }
const cache = path.join(here, '.cache');
fs.mkdirSync(cache, { recursive: true });
const out = path.join(cache, name + '.bundle.mjs');
await build({
  entryPoints: [path.join(here, tests[name])], bundle: true, platform: 'node', format: 'esm', outfile: out,
  alias: { three: path.join(here, '../../vendor/three.module.js') }, logLevel: 'warning',
  loader: { '.jpg': 'dataurl', '.png': 'dataurl', '.txt': 'text', '.glb': 'binary' },
});
const r = spawnSync(process.execPath, ['--max-old-space-size=8192', out, ...rest], { stdio: 'inherit', cwd: path.join(here, '../..') });
process.exit(r.status ?? 1);
