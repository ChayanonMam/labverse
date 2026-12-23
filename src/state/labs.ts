// Labs on demand. A lab is a folder of files with a manifest; its files are fetched once, checked against their
// SHA-256, and kept in a cache that belongs to exactly one version. The service worker answers from that cache, so a
// lab that says "ready" opens without a network. A new version is stored beside the old one and takes over only when
// every file has been checked; the old one goes when no window uses it any more.
import { create } from 'zustand';
import source from 'virtual:labs';
import { API, type Catalog, type LabFile, type LabInfo, type LabManifest, type LabModule } from '../sdk/contract';
import { native } from './files';
import { type Install, dropInstall, getSys, installs, putInstall, setSys } from './sysdb';
import { inRange, newer } from './version';
import { works } from './work';

export const CORE = __APP_VERSION__;
export const ROOT = typeof document === 'undefined' ? 'http://localhost/' : new URL('./', document.baseURI).href;
/** caches are shared by everything on the same origin, so their names carry the folder LABVERSE lives in */
export const SPACE = `lv${new URL(ROOT).pathname}`;
export const cacheOf = (id: string, version: string) => `${SPACE}lab-${id}@${version}`;
const dirOf = (id: string, version: string) => `${ROOT}labs/${id}/${version}/`;
/** false where files cannot be kept by us: inside the Android package they are already there, and without a service worker a lab runs only online */
export const canStore = () => !source && !native() && typeof caches !== 'undefined' && 'serviceWorker' in navigator && !!globalThis.crypto?.subtle;

export type Phase = 'none' | 'partial' | 'loading' | 'ready' | 'direct';
export interface LabState {
  id: string; /** newest version offered online that runs on this shell */ info: LabInfo | null; /** newest version of all, when this shell is too old for it */ tooNew: LabInfo | null;
  /** version that opens now */ current: Install | null; /** newer version waiting to be downloaded */ update: LabInfo | null;
  phase: Phase; done: number; total: number; error: string; /** the device is full */ full: boolean;
}
interface S { list: LabState[]; at: number; error: string; ready: boolean }
export const useLabs = create<S>()(() => ({ list: [], at: 0, error: '', ready: false }));
export const labState = (id: string) => useLabs.getState().list.find((l) => l.id === id) ?? null;
const patch = (id: string, o: Partial<LabState>) => useLabs.setState((s) => ({ list: s.list.map((l) => (l.id === id ? { ...l, ...o } : l)) }));

let catalog: Catalog = { v: 1, labs: [] }, have: Install[] = []; const jobs = new Map<string, { stop: AbortController; end: Promise<void> }>();

export function readCatalog(j: any): Catalog {
  const str = (x: unknown) => typeof x === 'string' && x.length > 0;
  if (j?.v !== 1 || !Array.isArray(j.labs)) throw new Error('รายการแล็บอ่านไม่ได้');
  return { v: 1, labs: j.labs.filter((l: any) => /^[a-z][a-z0-9-]{1,30}$/.test(l?.id) && /^\d+\.\d+\.\d+$/.test(l?.version) && [l.name, l.manifest, l.core].every(str) && /^[0-9a-f]{64}$/.test(l.sha256) && Number.isFinite(l.size)) };
}
/** newest complete version that runs on a given shell */
export function choose(l: Install[], id: string, core: string): Install | null {
  return l.filter((x) => x.id === id && x.ready && !x.bad && x.manifest.api <= API && inRange(core, x.manifest.core)).reduce<Install | null>((a, b) => (!a || newer(b.version, a.version) ? b : a), null);
}
const fits = (l: LabInfo, core: string) => l.api <= API && inRange(core, l.core);

/** recompute what the interface shows from the catalogue and the installed versions */
function view() {
  const ids = [...new Set([...catalog.labs.map((l) => l.id), ...have.map((h) => h.id)])], old = useLabs.getState().list;
  useLabs.setState({ ready: true, list: ids.map((id) => {
    const all = catalog.labs.filter((l) => l.id === id), best = (x: LabInfo[]) => x.reduce<LabInfo | null>((a, b) => (!a || newer(b.version, a.version) ? b : a), null), info = best(all.filter((l) => fits(l, CORE))), top = best(all), current = choose(have, id, CORE), was = old.find((l) => l.id === id), part = have.find((h) => h.id === id && !h.ready && (!info || h.version === info.version));
    const phase: Phase = !canStore() ? 'direct' : jobs.has(id) ? 'loading' : current ? 'ready' : part ? 'partial' : 'none';
    return { id, info, tooNew: top && (!info || newer(top.version, info.version)) ? top : null, current, update: canStore() && current && info && newer(info.version, current.version) ? info : null, phase, done: was?.done ?? 0, total: was?.total ?? 0, error: phase === 'loading' ? '' : was?.error ?? '', full: was?.full ?? false };
  }) });
}
/** description of a lab from whichever source is at hand */
export const about = (l: LabState): LabInfo | LabManifest => l.info ?? l.current?.manifest ?? l.tooNew!;

let begun: Promise<void> | null = null;
/** read what is on the device; the network is asked afterwards and nothing waits for it */
export const startLabs = () => (begun ??= (async () => {
  if (source) { catalog = { v: 1, labs: source.info as LabInfo[] }; view(); return; }
  try { have = (await installs()).filter((x) => x?.manifest?.files); } catch { have = []; }
  // the browser may have cleared the files but kept the list, or the other way round
  if (canStore()) for (const h of have) if (h.ready && !(await caches.has(cacheOf(h.id, h.version)))) { h.ready = false; await putInstall(h).catch(() => {}); }
  try { catalog = readCatalog(await getSys('catalog')); } catch { /* first start */ }
  if (catalog.labs.length) view(); const asked = refreshLabs(); if (!catalog.labs.length) await asked; else void asked;
})());
/** ask the site which labs and versions exist. Sends nothing but the request for a public file. */
export async function refreshLabs(): Promise<void> {
  if (source) return;
  try {
    const r = await fetch(`${ROOT}labs/index.json`, { cache: 'no-store', credentials: 'omit' }); if (!r.ok) throw new Error(`เซิร์ฟเวอร์ตอบกลับ ${r.status}`);
    catalog = readCatalog(await r.json()); useLabs.setState({ at: Date.now(), error: '' }); await setSys('catalog', catalog).catch(() => {});
  } catch (e) { useLabs.setState({ error: navigator.onLine ? `ตรวจรายการแล็บไม่ได้ ${(e as Error).message}` : 'ออฟไลน์อยู่ ใช้ได้เฉพาะแล็บที่ดาวน์โหลดไว้' }); }
  view();
}

// ------------------------------------------------------------------ download
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (d: BufferSource) => hex(await crypto.subtle.digest('SHA-256', d));
const MIME: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' };
/** what goes into the cache carries its own hash, so a later version can take an unchanged file from an earlier one */
export const stored = (path: string, d: BlobPart, sum: string, size: number) => new Response(d as BodyInit, { headers: { 'Content-Type': MIME[path.split('.').pop()!] ?? 'application/octet-stream', 'Content-Length': String(size), 'X-LV-SHA256': sum } });
class Full extends Error {}
const isFull = (e: unknown) => (e as Error)?.name === 'QuotaExceededError';

async function fetchFile(url: string, f: LabFile, onBytes: (n: number) => void, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  let last: Error = new Error('');
  for (let k = 0; k < 3; k++) {
    let got = 0;
    try {
      // a second attempt must not be served the same broken copy from the browser's own cache
      const r = await fetch(url, { cache: k ? 'reload' : 'no-cache', credentials: 'omit', signal }); if (!r.ok || !r.body) throw new Error(`เซิร์ฟเวอร์ตอบกลับ ${r.status}`);
      const out = new Uint8Array(f.size), rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; if (got + value.length > f.size) { await rd.cancel(); throw new Error(`ไฟล์ ${f.path} ไม่ตรงกับรายการ`); } out.set(value, got); got += value.length; onBytes(value.length); }
      if (got !== f.size || (await sha256(out)) !== f.sha256) throw new Error(`ไฟล์ ${f.path} ไม่ตรงกับรายการ`); return out;
    } catch (e) { onBytes(-got); if (signal.aborted) throw e; last = e as Error; if (k < 2) await new Promise((ok) => setTimeout(ok, 600 * 3 ** k)); }
  }
  throw last;
}
async function getManifest(l: LabInfo, signal: AbortSignal): Promise<LabManifest> {
  const r = await fetch(new URL(l.manifest, `${ROOT}labs/`), { cache: 'no-cache', credentials: 'omit', signal }); if (!r.ok) throw new Error(`เซิร์ฟเวอร์ตอบกลับ ${r.status}`); const d = await r.arrayBuffer();
  if ((await sha256(d)) !== l.sha256) throw new Error('รายการไฟล์ของแล็บไม่ตรงกับสารบัญ ลองใหม่อีกครั้ง'); return readManifest(JSON.parse(new TextDecoder().decode(d)), l);
}
export function readManifest(m: any, l: Pick<LabInfo, 'id' | 'version'>): LabManifest {
  if (m?.id !== l.id || m.version !== l.version || !Array.isArray(m.files) || !m.files.length) throw new Error('รายการไฟล์ของแล็บไม่ถูกต้อง');
  for (const f of m.files) if (typeof f?.path !== 'string' || /^[/\\]|\.\.|[:?#]/.test(f.path) || !/^[0-9a-f]{64}$/.test(f.sha256) || !Number.isInteger(f.size) || f.size < 0) throw new Error('รายการไฟล์ของแล็บไม่ถูกต้อง');
  if (![m.entry, ...(m.styles ?? [])].every((p: string) => m.files.some((f: LabFile) => f.path === p))) throw new Error('รายการไฟล์ของแล็บไม่ครบ'); return m;
}
const near = (m: LabManifest, f: LabFile) => new URL(f.path, dirOf(m.id, m.version)).href;

/** fetch every file of a version that is not on the device yet; may be stopped and continued at any time */
export function download(id: string, core = CORE): Promise<void> {
  const run = jobs.get(id); if (run) return run.end; const stop = new AbortController();
  const work = async () => {
    const l = catalog.labs.filter((x) => x.id === id && fits(x, core)).reduce<LabInfo | null>((a, b) => (!a || newer(b.version, a.version) ? b : a), null); if (!l) throw new Error('ไม่มีรุ่นของแล็บนี้ที่ใช้กับ LABVERSE รุ่นนี้ได้');
    patch(id, { done: 0, total: l.size }); let rec = have.find((h) => h.id === id && h.version === l.version);
    if (!rec || rec.bad) { const manifest = await getManifest(l, stop.signal); rec = { key: `${id}@${l.version}`, id, version: l.version, manifest, ready: false, at: Date.now() }; have = [...have.filter((h) => h.key !== rec!.key), rec]; await putInstall(rec); }
    const m = rec.manifest, c = await caches.open(cacheOf(id, m.version)), others = have.filter((h) => h.id === id && h.version !== m.version); let done = 0, shown = 0;
    const add = (n: number) => { done += n; const t = performance.now(); if (t - shown > 90 || done >= m.size) { shown = t; patch(id, { done, total: m.size }); } };
    const one = async (f: LabFile) => {
      const url = near(m, f); if ((await c.match(url))?.headers.get('X-LV-SHA256') === f.sha256) { add(f.size); return; }
      for (const o of others) { const g = o.manifest.files.find((x) => x.sha256 === f.sha256), r = g && (await (await caches.open(cacheOf(id, o.version))).match(near(o.manifest, g))); if (r) { const d = await r.arrayBuffer(); if ((await sha256(d)) === f.sha256) { await c.put(url, stored(f.path, d, f.sha256, f.size)); add(f.size); return; } } }
      const d = await fetchFile(url, f, add, stop.signal); try { await c.put(url, stored(f.path, d, f.sha256, f.size)); } catch (e) { throw isFull(e) ? new Full() : e; }
    };
    const queue = [...m.files].sort((a, b) => b.size - a.size); let failed: unknown = null;
    await Promise.all([0, 1, 2, 3].map(async () => { for (;;) { const f = queue.shift(); if (!f || failed) return; try { await one(f); } catch (e) { failed ??= e; stop.abort(); return; } } })); if (failed) throw failed;
    const miss = await missing(m); if (miss.length) throw new Error(`ไฟล์หายไป ${miss.length} ไฟล์ ลองดาวน์โหลดต่อ`);
    rec.ready = true; rec.at = Date.now(); await putInstall(rec);
  };
  // the entry must exist before the first change is shown, and must be gone before the last one
  const job = { stop, end: Promise.resolve() }; jobs.set(id, job); patch(id, { error: '', full: false }); view(); const quiet = { v: false }; stops.set(id, quiet);
  job.end = work().then(() => { jobs.delete(id); patch(id, { error: '' }); view(); void prune(id); }, (e: Error) => {
    jobs.delete(id); const full = e instanceof Full || isFull(e); view(); if (quiet.v) return; const text = full ? 'พื้นที่ในเครื่องไม่พอสำหรับไฟล์ของแล็บนี้' : !navigator.onLine ? 'การเชื่อมต่อขาดไป ส่วนที่ได้แล้วยังอยู่ กดดาวน์โหลดต่อได้' : e.name === 'TypeError' ? 'ติดต่อเซิร์ฟเวอร์ไม่ได้ ส่วนที่ได้แล้วยังอยู่ กดดาวน์โหลดต่อได้' : e.message;
    patch(id, { error: text, full }); throw new Error(text);
  }); return job.end;
}
const stops = new Map<string, { v: boolean }>();
/** stop for now; finished files stay */
export function pause(id: string) { const s = stops.get(id); if (s) s.v = true; jobs.get(id)?.stop.abort(); }

/** files a version should have and does not. `deep` also reads each file and compares its hash. */
export async function missing(m: LabManifest, deep = false): Promise<LabFile[]> {
  const c = await caches.open(cacheOf(m.id, m.version)), out: LabFile[] = [];
  for (const f of m.files) { const r = await c.match(near(m, f)); if (!r || (deep ? (await sha256(await r.arrayBuffer())) !== f.sha256 : r.headers.get('X-LV-SHA256') !== f.sha256)) { out.push(f); if (r) await c.delete(near(m, f)); } } return out;
}
/** read every file of the installed version again; damaged ones are thrown away so that a download replaces them */
export async function inspect(id: string): Promise<{ files: number; bad: number }> {
  const h = choose(have, id, CORE) ?? have.find((x) => x.id === id); if (!h) return { files: 0, bad: 0 }; const bad = (await missing(h.manifest, true)).length;
  if (bad) { h.ready = false; await putInstall(h); view(); } return { files: h.manifest.files.length, bad };
}

// ------------------------------------------------------------------ removing
/** windows hold a shared lock on the version they run, so its files are not taken away from under them */
const inUse = async (h: Install) => { if (!navigator.locks) return false; const q = await navigator.locks.query(); return !!q.held?.some((l) => l.name === cacheOf(h.id, h.version)); };
const drop = async (h: Install) => { await caches.delete(cacheOf(h.id, h.version)); await dropInstall(h.key); have = have.filter((x) => x.key !== h.key); };
/** versions nobody needs: older than the one that opens, or left unfinished by it */
export async function prune(id: string) { const cur = choose(have, id, CORE); if (!cur || jobs.has(id)) return; for (const h of have.filter((x) => x.id === id && x.key !== cur.key)) if ((newer(cur.version, h.version) || h.bad) && !(await inUse(h))) await drop(h); view(); }
/** take a lab off the device. Projects made with it stay. A window that has run the lab opens again without it. */
export async function removeLab(id: string) {
  if (works().length) throw new Error('ออกจากห้องแล็บก่อนลบ'); pause(id); await jobs.get(id)?.end.catch(() => {}); const l = have.filter((x) => x.id === id), ran = loaded(id);
  for (const h of l) { holds.get(cacheOf(id, h.version))?.(); holds.delete(cacheOf(id, h.version)); }
  // a page that was just closed lets go a moment later
  for (let k = 0; ; k++) { const busy = await Promise.all(l.map(inUse)); if (!busy.some(Boolean)) break; if (k >= 12) { if (ran) for (const h of l) hold(cacheOf(id, h.version)); throw new Error('แล็บนี้ยังเปิดอยู่ในอีกหน้าต่าง ปิดหน้าต่างนั้นก่อนลบ'); } await new Promise((ok) => setTimeout(ok, 250)); }
  for (const h of l) await drop(h); patch(id, { error: '', full: false, done: 0 }); view(); if (ran) location.reload();
}
/** make room for a download by giving up the version in use now */
export async function replaceLab(id: string) { for (const h of have.filter((x) => x.id === id)) if (!(await inUse(h))) await drop(h); view(); return download(id); }

// ------------------------------------------------------------------ running
let modules: Record<string, Promise<LabModule>> = {};
export const loaded = (id: string) => !!modules[id];
const holds = new Map<string, () => void>();
function hold(name: string) { if (!holds.has(name)) void navigator.locks?.request(name, { mode: 'shared' }, () => new Promise<void>((ok) => { holds.set(name, ok); })).catch(() => {}); }
const style = (href: string) => new Promise<void>((ok, no) => { if ([...document.styleSheets].some((s) => s.href === href)) { ok(); return; } const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = () => ok(); l.onerror = () => { l.remove(); no(new Error('โหลดหน้าตาของแล็บไม่ได้')); }; document.head.append(l); });
async function open(id: string, m: Pick<LabManifest, 'version' | 'entry' | 'styles'>): Promise<LabModule> {
  const dir = dirOf(id, m.version); await Promise.all(m.styles.map((s) => style(new URL(s, dir).href))); const lab = ((await import(/* @vite-ignore */ new URL(m.entry, dir).href)) as { default: LabModule }).default;
  if (lab?.id !== id || lab.api > API || !lab.pages?.Lab) throw new Error('ไฟล์ของแล็บไม่ตรงกับรุ่นของแอป'); return lab;
}
/** files come from the cache only while a service worker answers for this page; right after the first visit that takes a moment */
async function controlled(ms = 5000) { const w = navigator.serviceWorker; if (w.controller) return true; return new Promise<boolean>((ok) => { const t = setTimeout(() => ok(!!w.controller), ms); w.addEventListener('controllerchange', () => { clearTimeout(t); ok(true); }, { once: true }); }); }
/** the running lab; it must be on the device, or reachable where nothing can be stored */
export function loadLab(id: string): Promise<LabModule> {
  return (modules[id] ??= (async () => {
    await startLabs(); if (source) return (await source.load[id]()).default as LabModule;
    if (!canStore()) { const l = catalog.labs.find((x) => x.id === id && fits(x, CORE)); if (!l) throw new Error('ไม่พบแล็บนี้'); return open(id, l); }
    for (;;) {
      const h = choose(have, id, CORE); if (!h) throw new Error('ยังไม่ได้ดาวน์โหลดแล็บนี้');
      hold(cacheOf(id, h.version)); const kept = await controlled(); try { const lab = await open(id, h.manifest); void prune(id); return lab; } catch (e) {
        if (!kept) throw new Error('หน้านี้เปิดโดยไม่ผ่านตัวจัดการออฟไลน์ โหลดหน้าใหม่ตามปกติแล้วลองอีกครั้ง'); const miss = await missing(h.manifest, true); if (miss.length) { h.ready = false; await putInstall(h); view(); throw new Error('ไฟล์ของแล็บไม่ครบ ดาวน์โหลดส่วนที่ขาดก่อน'); }
        // complete but does not start: go back to an earlier version when there is one
        h.bad = (e as Error).message; await putInstall(h); view(); if (!choose(have, id, CORE)) { h.bad = undefined; await putInstall(h); view(); throw e; }
      }
    }
  })().catch((e) => { delete modules[id]; throw e; }));
}
/** before the shell changes version: every installed lab must have a version for the new one. Returns the names of those that do not. */
export async function prepareFor(core: string): Promise<string[]> {
  if (!canStore()) return []; const out: string[] = [];
  for (const id of new Set(have.filter((h) => h.ready).map((h) => h.id))) { if (choose(have, id, core)) continue; if (catalog.labs.some((l) => l.id === id && fits(l, core))) await download(id, core); if (!choose(have, id, core)) out.push(have.find((h) => h.id === id)!.manifest.name); } return out;
}
export const installedSize = () => have.reduce((s, h) => s + h.manifest.files.reduce((a, f) => a + f.size, 0), 0);
