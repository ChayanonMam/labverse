// Builds the site into dist/: the shell, every lab as its own package, and the service worker that knows them.
//   node tools/build.mjs [--release] [--out dir] [--core 1.2.0] [--lab electronics=1.3.0]
// --release also checks that nothing already published under a version number has changed (labs.lock.json).
// --live <address> checks the same against the site that is online, for builds that run on a server.
// --core and --lab set other version numbers; the update tests use them to make a "next" version.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import { buildLabs, sha, walk, wire } from './labs.mjs';

const { values: a } = parseArgs({ options: { release: { type: 'boolean' }, live: { type: 'string' }, out: { type: 'string', default: 'dist' }, core: { type: 'string' }, lab: { type: 'string', multiple: true, default: [] }, only: { type: 'string' } } });
const out = a.out, version = a.core ?? JSON.parse(readFileSync('package.json', 'utf8')).version, over = Object.fromEntries(a.lab.map((x) => { const [id, v] = x.split('='); return [id, { version: v }]; })); process.env.LV_CORE = version;
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;

await build({ logLevel: 'warn', build: { outDir: resolve(out), emptyOutDir: true } });
const labs = await buildLabs(out, over);

const rel = JSON.parse(readFileSync('src/release.json', 'utf8')); writeFileSync(join(out, 'release.json'), JSON.stringify({ version, ...rel }, null, 1)); writeFileSync(join(out, '.nojekyll'), '');
// what the shell needs to start and run without a network. Large icons are read by the system once, when the app is
// installed; .woff copies of the fonts are for browsers too old to run the lab.
const core = walk(out).filter((p) => !/^(labs\/|sw\.js$|release\.json$|_headers$|\.nojekyll$|icon-512|icon-maskable)|\.(woff|map)$/.test(p)).map((p) => { const d = readFileSync(join(out, p)); return { p, d, f: [p, d.length, sha(d)] }; });
const files = core.map((x) => x.f), id = sha(JSON.stringify([version, files])).slice(0, 12);
await build({ configFile: false, publicDir: false, logLevel: 'warn', define: { __CORE__: JSON.stringify({ version, build: id, records: rel.records, files }) }, build: { target: 'es2022', outDir: resolve(out), emptyOutDir: false, rollupOptions: { input: resolve('src/sw.ts'), output: { format: 'iife', entryFileNames: 'sw.js' } } } });

if (a.live) {
  const r = await fetch(new URL('labs/index.json', a.live), { cache: 'no-store' }).catch((e) => ({ ok: false, status: e.message })), old = r.ok ? await r.json() : null;
  if (!old && r.status !== 404) { console.error(`\nCannot compare with ${a.live}: ${r.status}`); process.exit(1); } if (!old) console.log('Nothing is online yet.');
  for (const l of labs) if (old?.labs.some((x) => x.id === l.id && x.version === l.version && x.sha256 !== l.sha256)) { console.error(`\n${l.id} ${l.version} is online with other files. Raise "version" in src/labs/${l.id}/module.json.`); process.exit(1); }
}
if (a.release) {
  const lock = existsSync('labs.lock.json') ? JSON.parse(readFileSync('labs.lock.json', 'utf8')) : {};
  for (const l of labs) { const was = lock[l.id]?.[l.version]; if (was && was !== l.sha256) { console.error(`\n${l.id} ${l.version} was published with other files. Raise "version" in src/labs/${l.id}/module.json.`); rmSync(join(out, 'labs/index.json')); process.exit(1); } (lock[l.id] ??= {})[l.version] = l.sha256; }
  writeFileSync('labs.lock.json', JSON.stringify(lock, null, 2) + '\n');
}
console.log(`\nLABVERSE ${version} (${id}): shell ${files.length} files, ${mb(files.reduce((s, f) => s + f[1], 0))}, about ${mb(core.reduce((s, x) => s + wire(x.p, x.d), 0))} compressed`);
for (const l of labs) console.log(`${l.id} ${l.version}: ${mb(l.size)}, about ${mb(l.transfer)} compressed, manifest ${l.sha256.slice(0, 12)}`);
