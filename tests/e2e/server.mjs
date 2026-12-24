// A static host for the tests: serves a folder under a sub-path the way GitHub Pages does, compresses like a real host,
// and can be told to break a transfer or to go away completely.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8' };
export async function host(dir, { base = process.env.LV_ROOT ? '/' : '/labverse/', port = 0 } = {}) {
  if (/^https:/.test(dir)) return { url: dir, hits: [], start: async () => {}, stop: async () => {} }; // the site that is online, for tests that only use it
  const s = { dir, base, hits: [], /** (path) => 'cut' | 'corrupt' | undefined */ hurt: null, /** bytes per second for each answer */ rate: 0 }, open = new Set();
  const srv = createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'); if (!u.pathname.startsWith(base)) { r.writeHead(404).end(); return; } let p = decodeURIComponent(u.pathname.slice(base.length)); if (p === 'index.html') { r.writeHead(308, { Location: base }).end(); return; } // Cloudflare Pages answers this way
    p ||= 'index.html'; const f = join(s.dir, p); s.hits.push(p); if (p.includes('..') || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>404</h1>'); return; }
    let d = readFileSync(f); const ext = p.split('.').pop(), how = s.hurt?.(p), h = { 'Content-Type': TYPE[ext] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' }; if (how === 'corrupt') { d = Buffer.from(d); d[d.length >> 1] ^= 1; }
    if (/^(html|m?js|css|json|wasm|txt|webmanifest)$/.test(ext) && /gzip/.test(q.headers['accept-encoding'] ?? '')) { d = gzipSync(d, { level: 1 }); h['Content-Encoding'] = 'gzip'; } h['Content-Length'] = d.length; r.writeHead(200, h);
    if (how === 'cut') { r.write(d.subarray(0, d.length >> 1)); setTimeout(() => r.destroy(), 60); return; }
    if (s.rate) { for (let i = 0; i < d.length && !r.destroyed; i += 16384) { r.write(d.subarray(i, i + 16384)); await new Promise((ok) => setTimeout(ok, 16384e3 / s.rate)); } r.end(); } else r.end(d);
  });
  srv.on('connection', (c) => { open.add(c); c.on('close', () => open.delete(c)); }); const listen = (n) => new Promise((ok) => srv.listen(n, '127.0.0.1', ok)); await listen(port); s.port = srv.address().port; s.url = `http://localhost:${s.port}${base}`;
  s.stop = () => new Promise((ok) => { srv.close(ok); for (const c of open) c.destroy(); }); s.start = () => listen(s.port); return s;
}
