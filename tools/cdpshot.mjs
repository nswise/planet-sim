// usage: node cdpshot.mjs <url> <out.png> <seconds> [width height]
import { spawn } from 'child_process'; import fs from 'fs';
const [url, out, secs, W = '1400', H = '850'] = process.argv.slice(2);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9300 + Math.floor(Math.random() * 500);
const prof = out + '.prof';
const p = spawn(edge, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {} await sleep(200); }
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + JSON.stringify(m.params.exceptionDetails).slice(0, 600)); else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)); };
const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.navigate', { url });
for (let k = 0; k < +secs / 10; k++) { await sleep(10000); const pr = await cmd('Runtime.evaluate', { expression: `JSON.stringify({t: ${(k + 1) * 10}, ready: window.__moon && __moon.terrain.ready, prog: window.__moon && __moon.terrain.progress, st: window.__moon && __moon.terrain.stats, w: window.__moon && __moon.terrain.workers.length})`, returnByValue: true }); console.log(pr.result?.result?.value); }
if (process.env.PROBE) { const pr = await cmd('Runtime.evaluate', { expression: process.env.PROBE, returnByValue: true }); console.log('PROBE:', JSON.stringify(pr.result?.result?.value ?? pr.result)); }
const hud = await cmd('Runtime.evaluate', { expression: "document.getElementById('hud').innerText", returnByValue: true });
const shot = await cmd('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('HUD:', hud.result?.result?.value?.replace(/\n/g, ' | '));
for (const l of logs.slice(0, 12)) console.log(l);
ws.close(); p.kill();

