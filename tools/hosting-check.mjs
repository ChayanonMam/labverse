// Does the built site fit a free host, and does a host deliver it unchanged?
//   node tools/hosting-check.mjs dist                     sizes against the limits
//   node tools/hosting-check.mjs dist https://...         also fetches every file and compares it with dist/
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { walk, wire } from './labs.mjs';
const [dir = 'dist', to] = process.argv.slice(2), files = walk(dir).map((p) => ({ p, d: readFileSync(join(dir, p)) })), MB = 1e6, total = files.reduce((s, f) => s + f.d.length, 0), top = files.reduce((a, b) => (b.d.length > a.d.length ? b : a)), send = files.filter((f) => !/\.(woff|map)$|^_headers$|^\.nojekyll$/.test(f.p)).reduce((s, f) => s + wire(f.p, f.d), 0); let bad = 0;
const row = (name, have, max, unit) => { const ok = have <= max; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${unit === 'files' ? have : (have / (unit === 'MiB' ? 1048576 : MB)).toFixed(2)} of ${unit === 'files' ? max : (max / (unit === 'MiB' ? 1048576 : MB)).toFixed(0)} ${unit}`); };
// limits as published on 2026-12-23, see docs/HOSTING.md
row('GitHub Pages, whole site', total, 1e9, 'MB'); row('GitHub, largest file', top.d.length, 100 * 1048576, 'MiB'); row('Cloudflare Pages free, files', files.length, 20000, 'files'); row(`Cloudflare Pages, largest file (${top.p})`, top.d.length, 25 * 1048576, 'MiB');
console.log(`     one complete first visit sends about ${(send / MB).toFixed(1)} MB; 100 GB a month is about ${Math.floor(1e11 / send).toLocaleString('en')} of them`);
if (to) {
  const base = to.endsWith('/') ? to : to + '/'; if (!/^https:|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(base)) { console.log('FAIL the address must be HTTPS, or offline use cannot work'); bad++; }
  const want = { js: /javascript/, mjs: /javascript/, wasm: /application\/wasm/, css: /text\/css/, json: /json/, webmanifest: /json/, html: /text\/html/ }, sha = (d) => createHash('sha256').update(d).digest('hex'), list = files.filter((f) => !/^(_headers|\.nojekyll)$/.test(f.p)); let same = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { for (let f; (f = list.shift()); ) { try { const r = await fetch(base + (f.p === 'index.html' ? '' : f.p), { cache: 'no-store' }), d = Buffer.from(await r.arrayBuffer()), t = r.headers.get('content-type') ?? '', w = want[f.p.split('.').pop()]; if (!r.ok) throw new Error(`status ${r.status}`); if (sha(d) !== sha(f.d)) throw new Error('delivered with changes'); if (w && !w.test(t)) throw new Error(`content type ${t}`); same++; } catch (e) { bad++; console.log(`FAIL ${f.p}: ${e.message}`); } } }));
  console.log(`${bad ? 'FAIL' : 'ok  '} ${same} files delivered unchanged from ${base}`);
}
process.exitCode = bad ? 1 : 0;
