/// <reference lib="webworker" />
// Service worker. Keeps the shell of LABVERSE on the device, one cache per build, and serves lab files from the caches
// the page fills (state/labs.ts). A new build is fetched and checked completely while the old one keeps running; it
// takes over only when the page asks. The build before it is kept, both for windows that still run it and as a way back.
declare const self: ServiceWorkerGlobalScope;
/** written by tools/build.mjs: path, size and SHA-256 of every file of the shell */
declare const __CORE__: { version: string; build: string; records: number; files: [string, number, string][] };

const CORE = __CORE__; // the text of the list is put in here: name it once
const ROOT = new URL('./', self.registration.scope), SPACE = `lv${ROOT.pathname}`, NAME = `${SPACE}core-${CORE.build}`, META = `${SPACE}meta`, COVERS = `${SPACE}covers`, POINTER = new URL('./__active', ROOT).href;
interface Slot { cache: string; version: string; records: number }
interface Active { now: Slot; prev: Slot | null; /** version the user went back from */ left?: string }
const me: Slot = { cache: NAME, version: CORE.version, records: CORE.records };

let memo: Active | null = null;
async function active(): Promise<Active | null> { if (memo) return memo; const r = await (await caches.open(META)).match(POINTER); return (memo = r ? ((await r.json()) as Active) : null); }
async function point(a: Active) { memo = a; await (await caches.open(META)).put(POINTER, new Response(JSON.stringify(a), { headers: { 'Content-Type': 'application/json' } })); }

const MIME: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html; charset=utf-8', wasm: 'application/wasm', json: 'application/json', webmanifest: 'application/manifest+json', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', txt: 'text/plain; charset=utf-8' };
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''), sha = async (d: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', d));
const at = (path: string) => new URL(path, ROOT).href;
const put = (c: Cache, path: string, d: ArrayBuffer, sum: string) => c.put(at(path), new Response(d, { headers: { 'Content-Type': MIME[path.split('.').pop()!] ?? 'application/octet-stream', 'Content-Length': String(d.byteLength), 'X-LV-SHA256': sum } }));
async function tell(m: object) { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(m); }

/** bring this build's cache up to date; rejects unless every file is there and matches */
async function fill() {
  const c = await caches.open(NAME), old = (await caches.keys()).filter((k) => k.startsWith(`${SPACE}core-`) && k !== NAME), total = CORE.files.reduce((s, f) => s + f[1], 0); let done = 0;
  const one = async ([path, size, sum]: [string, number, string]) => {
    if ((await c.match(at(path)))?.headers.get('X-LV-SHA256') === sum) return;
    for (const k of old) { const r = await (await caches.open(k)).match(at(path)); if (r?.headers.get('X-LV-SHA256') === sum) { const d = await r.arrayBuffer(); if ((await sha(d)) === sum) { await put(c, path, d, sum); return; } } }
    for (let k = 0; ; k++) try {
      // the address "index.html" is redirected by some hosts, and a redirected answer may not be used for a page
      const r = await fetch(path === 'index.html' ? ROOT.href : at(path), { cache: 'reload', credentials: 'omit' }), d = await r.arrayBuffer(); if (!r.ok) throw new Error(`${path}: ${r.status}`);
      if (d.byteLength !== size || (await sha(d)) !== sum) throw new Error(`${path}: does not match this build`); await put(c, path, d, sum); return;
    } catch (e) { if (k >= 2) throw e; await new Promise((ok) => setTimeout(ok, 700 * 3 ** k)); }
  };
  const queue = [...CORE.files]; await Promise.all([0, 1, 2, 3].map(async () => { for (;;) { const f = queue.shift(); if (!f) return; await one(f); done += f[1]; void tell({ t: 'core-progress', version: CORE.version, done, total }); } }));
}
async function check() { const c = await caches.open(NAME), bad: string[] = []; for (const [path, , sum] of CORE.files) { const r = await c.match(at(path)); if (!r || (await sha(await r.arrayBuffer())) !== sum) { bad.push(path); await c.delete(at(path)); } } return bad; }

self.addEventListener('install', (e) => e.waitUntil(fill().catch((x) => { void tell({ t: 'core-failed', version: CORE.version, message: String((x as Error).message ?? x) }); throw x; })));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const a = await active().catch(() => null), prev = a && a.now.cache !== NAME && (await caches.has(a.now.cache)) ? a.now : a?.now.cache === NAME ? a.prev : null; await point({ now: me, prev });
  for (const k of await caches.keys()) if ((k.startsWith(`${SPACE}core-`) && k !== NAME && k !== prev?.cache) || (/^workbox-/.test(k) && k.endsWith(ROOT.href))) await caches.delete(k); // the second kind belonged to LABVERSE 1.0.0
  await self.clients.claim();
})()));

async function core(path: string, req: Request | null): Promise<Response> {
  const a = await active(); for (const k of a ? [a.now, a.prev] : [me]) { const r = k && (await (await caches.open(k.cache)).match(at(path))); if (r) return r; }
  return fetch(req ?? at(path));
}
async function labFile(url: URL, req: Request): Promise<Response> {
  const m = /labs\/([a-z0-9-]+)\/(\d+\.\d+\.\d+)\//.exec(url.pathname)!, key = url.origin + url.pathname, name = `${SPACE}lab-${m[1]}@${m[2]}`;
  if (await caches.has(name)) { const r = await (await caches.open(name)).match(key); if (r) return r; }
  if (!/\/cover\.\w+$/.test(url.pathname)) return fetch(req);
  // pictures of labs that are not on the device: keep the last few, so the list looks the same offline
  const c = await caches.open(COVERS), had = await c.match(key); if (had) return had; const r = await fetch(req);
  if (r.ok) { await c.put(key, r.clone()).catch(() => {}); const l = await c.keys(); for (const k of l.slice(0, Math.max(0, l.length - 24))) await c.delete(k); } return r;
}
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url); if (req.method !== 'GET' || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  const path = decodeURIComponent(url.pathname.slice(ROOT.pathname.length));
  if (/^labs\/[a-z0-9-]+\/\d+\.\d+\.\d+\//.test(path)) { e.respondWith(labFile(url, req)); return; }
  if (path === 'release.json' || path === 'labs/index.json' || path === 'sw.js') return; // always asked of the site
  const known = CORE.files.some((f) => f[0] === path);
  if (req.mode === 'navigate') { e.respondWith(core(known ? path : 'index.html', null)); return; }
  if (known || path.startsWith('assets/')) e.respondWith(core(path, req));
});

self.addEventListener('message', (e) => {
  const m = e.data as { type?: string } | null, answer = (x: object) => e.ports[0]?.postMessage(x), run = (f: () => Promise<object>) => e.waitUntil(f().then(answer, (x) => answer({ ok: false, message: String((x as Error).message ?? x) })));
  switch (m?.type) {
    case 'SKIP_WAITING': e.waitUntil(self.skipWaiting()); break; // the name LABVERSE 1.0.0 uses as well
    case 'verify': run(async () => { let bad = await check(); if (bad.length) { await fill(); bad = await check(); } return { ok: !bad.length, version: CORE.version, records: CORE.records }; }); break;
    case 'status': run(async () => { const a = await active(), c = await caches.open(a?.now.cache ?? NAME), n = (await c.keys()).length; return { ok: true, version: a?.now.version ?? CORE.version, worker: CORE.version, files: n, complete: a?.now.cache !== NAME || n >= CORE.files.length, size: CORE.files.reduce((s, f) => s + f[1], 0), prev: a?.prev ?? null, left: a?.left ?? null }; }); break;
    case 'repair': run(async () => { await fill(); return { ok: true }; }); break;
    case 'rollback': run(async () => { const a = await active(); if (!a?.prev || !(await caches.has(a.prev.cache))) throw new Error('ไม่มีรุ่นก่อนหน้าในเครื่องนี้'); if (a.prev.records < a.now.records) throw new Error('รุ่นก่อนหน้าอ่านข้อมูลที่บันทึกไว้ไม่ได้'); await point({ now: a.prev, prev: a.now, left: a.now.version }); return { ok: true, version: a.prev.version }; }); break;
  }
});
export {};
