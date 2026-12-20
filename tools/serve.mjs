// Serves the game from this folder on your own computer (http://localhost:8123)
// and opens it in your browser. Play.bat runs it after building. No packages
// needed: plain Node.js. Only this computer can reach it (it listens on
// 127.0.0.1), and nothing is cached, so a rebuild shows on the next reload.
//
//   node tools/serve.mjs            serve on 8123 (or the next free port)
//   node tools/serve.mjs --open     ...and open the game in the default browser
//   node tools/serve.mjs --port 9000
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const OPEN = args.includes('--open');
const pi = args.indexOf('--port');
const FIRST_PORT = pi >= 0 ? Number(args[pi + 1]) : 8123;
const PAGE = 'world.html';

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.ico': 'image/x-icon',
};

// The file a request asks for, or null if it would leave the game folder.
export function fileFor(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0].split('#')[0]); } catch { return null; }
  if (p === '/' || p === '') p = '/' + PAGE;
  const f = resolve(join(root, p));
  return f === root || f.startsWith(root + sep) ? f : null;
}

function handle(req, res) {
  const f = fileFor(ROOT, req.url || '/');
  let st = null;
  try { st = f && statSync(f); } catch { st = null; }
  if (!st || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  res.writeHead(200, {
    'Content-Type': MIME[extname(f).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(f).pipe(res);
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).unref(); } catch { /* the address is printed anyway */ }
}

function listen(port, triesLeft) {
  const server = createServer(handle);
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && triesLeft > 0) listen(port + 1, triesLeft - 1);
    else { console.error(`Could not start the local server: ${e.message}`); process.exit(1); }
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}/`;
    console.log(`\nThe game is running at ${url}`);
    console.log(`(the old scale-model simulator is at ${url}index.html)`);
    console.log('Keep this window open while you play. Close it to stop.\n');
    if (OPEN) openBrowser(url);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) listen(FIRST_PORT, 20);
