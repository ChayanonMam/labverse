// Updates of the app itself. In a browser the service worker fetches and checks a new build in the background and then
// waits; nothing changes until the user says so, and then only after the open project is on disk. Nothing about the user
// or their projects is sent.
import { create } from 'zustand';
import source from 'virtual:labs';
import type { CoreRelease } from '../sdk/contract';
import { loadProject } from './db';
import { native } from './files';
import { CORE, ROOT, prepareFor, refreshLabs } from './labs';
import { type Apk, cleanApk, fetchApk, latestApk } from './native-update';
import { useNav } from './nav';
import { toast } from './settings';
import { keepPoint } from './sysdb';
import { newer } from './version';
import { flush, works } from './work';

type Kind = 'idle' | 'checking' | 'none' | /** Android: a package can be downloaded */ 'available' | 'loading' | /** may be applied now */ 'ready' | 'applying' | /** another window changed the version */ 'stale' | 'error';
interface S { kind: Kind; msg: string; progress: number; version: string; notes: string[]; apk: Apk | null; /** the notice was put away until the next start */ later: boolean; at: number }
export const useUpdate = create<S>()(() => ({ kind: 'idle', msg: '', progress: 0, version: '', notes: [], apk: null, later: false, at: 0 }));
const set = useUpdate.setState, AFTER = 'labverse.after';
let reg: ServiceWorkerRegistration | null = null, mine = false, install: (() => Promise<void>) | null = null;

export function readRelease(j: any): CoreRelease { if (!/^\d+\.\d+\.\d+$/.test(j?.version)) throw new Error('ข้อมูลรุ่นอ่านไม่ได้'); return { version: j.version, date: String(j.date ?? ''), notes: (Array.isArray(j.notes) ? j.notes : []).map(String).slice(0, 30), api: Number(j.api) || 1, records: Number(j.records) || 1 }; }
/** what the site offers now */
async function latest(): Promise<CoreRelease> { const r = await fetch(`${ROOT}release.json`, { cache: 'no-store', credentials: 'omit' }); if (!r.ok) throw new Error(`เซิร์ฟเวอร์ตอบกลับ ${r.status}`); return readRelease(await r.json()); }
/** ask a service worker and wait for its answer */
export const askWorker = <T,>(w: ServiceWorker | null | undefined, type: string, ms = 60000) => new Promise<T>((ok, no) => { if (!w) { no(new Error('ตัวจัดการออฟไลน์ยังไม่ทำงาน')); return; } const c = new MessageChannel(), t = setTimeout(() => no(new Error('ตัวจัดการออฟไลน์ไม่ตอบ')), ms); c.port1.onmessage = (e) => { clearTimeout(t); if (e.data?.ok) ok(e.data as T); else no(new Error(e.data?.message ?? 'ไม่สำเร็จ')); }; w.postMessage({ type }, [c.port2]); });

const waiting = async () => { const r = await latest().catch(() => null), n = r && newer(r.version, CORE) ? r : null; set({ kind: 'ready', msg: '', progress: 1, version: n?.version ?? '', notes: n?.notes ?? [] }); };
function follow(w: ServiceWorker) {
  if (!navigator.serviceWorker.controller) return; // the very first visit installs, it does not update
  set({ kind: 'loading', msg: 'กำลังดาวน์โหลดรุ่นใหม่', progress: 0 });
  w.addEventListener('statechange', () => { if (w.state === 'installed') void waiting(); else if (w.state === 'redundant' && useUpdate.getState().kind === 'loading') set({ kind: 'error', msg: 'ดาวน์โหลดรุ่นใหม่ไม่ครบ รุ่นเดิมยังใช้ได้ตามปกติ ระบบจะลองใหม่ครั้งหน้า' }); });
}

export async function checkUpdate(quiet = false): Promise<void> {
  const k = useUpdate.getState().kind; if (k === 'ready' || k === 'loading' || k === 'applying' || k === 'checking') return; if (!quiet) set({ kind: 'checking', msg: '' }); void refreshLabs();
  try {
    if (!navigator.onLine) throw new Error('ไม่ได้เชื่อมต่ออินเทอร์เน็ต');
    if (native()) { const a = await latestApk(); set(a && newer(a.version, CORE) ? { kind: 'available', apk: a, version: a.version, notes: a.notes.split('\n').filter(Boolean), at: Date.now() } : { kind: 'none', msg: a ? 'ใช้รุ่นล่าสุดอยู่แล้ว' : 'ยังไม่มีรุ่นที่เผยแพร่', at: Date.now() }); return; }
    if (source) { set({ kind: 'none', msg: 'โหมดพัฒนาไม่มีการอัปเดต' }); return; }
    const r = await latest(); if (!newer(r.version, CORE)) { set({ kind: 'none', msg: 'ใช้รุ่นล่าสุดอยู่แล้ว', at: Date.now() }); return; }
    set({ version: r.version, notes: r.notes, at: Date.now() }); if (!reg) { set({ kind: 'none', msg: `มีรุ่น ${r.version} แล้ว โหลดหน้านี้ใหม่เพื่อใช้รุ่นใหม่` }); return; }
    await reg.update(); if (reg.waiting) { await waiting(); return; } if (!reg.installing && useUpdate.getState().kind === 'checking') set({ kind: 'none', msg: `รุ่น ${r.version} กำลังเผยแพร่ ลองตรวจอีกครั้งภายหลัง` });
  } catch (e) { if (!quiet) set({ kind: 'error', msg: (e as Error).name === 'TypeError' ? 'ติดต่อเซิร์ฟเวอร์ไม่ได้' : (e as Error).message }); }
}
export async function downloadApk(): Promise<void> { const { apk } = useUpdate.getState(); if (!apk) return; set({ kind: 'loading', progress: 0, msg: 'กำลังดาวน์โหลด' }); try { install = await fetchApk(apk, (progress) => set({ progress })); set({ kind: 'ready', msg: 'ตรวจไฟล์และลายเซ็นแล้ว' }); } catch (e) { set({ kind: 'error', msg: (e as Error).message }); } }

/** keep the open project as it is, on disk and as a recovery point */
async function secure() { await flush(); const { page, arg } = useNav.getState(); if (page === 'lab' && arg) { const p = await loadProject(arg); if (p) await keepPoint(p, 'update').catch(() => {}); } }
/**
 * Change to the version that is ready. In this order: save what is open, read back every file of the new version, make
 * sure the installed labs run on it, and only then hand over. Any failure leaves the old version running.
 */
export async function applyUpdate(): Promise<void> {
  const step = (msg: string) => set({ kind: 'applying', msg });
  try {
    step('กำลังบันทึกงานที่เปิดอยู่'); await secure(); if (native()) { await install?.(); set({ kind: 'ready', msg: '' }); return; }
    const w = reg?.waiting; if (!w) throw new Error('รุ่นใหม่ยังไม่พร้อม'); step('กำลังตรวจไฟล์ของรุ่นใหม่'); const v = await askWorker<{ version: string }>(w, 'verify', 120000);
    step('กำลังเตรียมแล็บให้เข้ากับรุ่นใหม่'); await refreshLabs(); const no = await prepareFor(v.version); if (no.length) throw new Error(`${no.join(', ')} ยังไม่มีรุ่นที่ใช้กับ LABVERSE ${v.version} ได้ จึงยังไม่เปลี่ยนรุ่น`);
    await flush(); step('กำลังเปลี่ยนเป็นรุ่นใหม่'); sessionStorage.setItem(AFTER, JSON.stringify({ to: v.version, lab: works().length > 0 })); mine = true; w.postMessage({ type: 'SKIP_WAITING' });
    setTimeout(() => { if (mine) { mine = false; set({ kind: 'error', msg: 'เปลี่ยนรุ่นไม่สำเร็จ งานของคุณบันทึกไว้แล้ว ปิดทุกหน้าต่างแล้วเปิดใหม่' }); } }, 20000);
  } catch (e) { set({ kind: 'ready', msg: `ยังไม่ได้อัปเดต ${(e as Error).message}` }); }
}
/** go back to the build before this one, which is still on the device */
export async function goBackVersion(): Promise<void> { await secure(); const r = await askWorker<{ version: string }>(navigator.serviceWorker.controller, 'rollback'); sessionStorage.setItem(AFTER, JSON.stringify({ to: r.version, back: true })); location.reload(); }
export interface CoreStatus { version: string; worker: string; files: number; complete: boolean; size: number; prev: { version: string } | null; left: string | null }
export const coreStatus = () => askWorker<CoreStatus>(navigator.serviceWorker?.controller, 'status', 8000);

/** called once at start */
export async function startUpdates() {
  if (native()) { cleanApk(); return; } if (source || !('serviceWorker' in navigator)) return;
  try { const a = JSON.parse(sessionStorage.getItem(AFTER) ?? 'null'); sessionStorage.removeItem(AFTER); if (a) toast(a.back ? { kind: 'info', text: `กลับมาใช้รุ่น ${CORE}` } : a.to === CORE ? { kind: 'good', text: `อัปเดตเป็นรุ่น ${CORE} แล้ว`, sub: a.lab ? 'เปิดงานเดิมให้ต่อจากที่บันทึกไว้' : undefined } : { kind: 'warn', text: 'ยังเป็นรุ่นเดิมอยู่', sub: 'ปิดทุกหน้าต่างของ LABVERSE แล้วเปิดใหม่' }); } catch { /* nothing to report */ }
  const sw = navigator.serviceWorker, had = !!sw.controller; let first = !had;
  sw.addEventListener('controllerchange', () => { if (mine) { mine = false; location.reload(); return; } if (first) { first = false; return; } set({ kind: 'stale', later: false, msg: 'LABVERSE ถูกอัปเดตจากอีกหน้าต่าง หน้านี้ยังทำงานต่อได้ เปิดใหม่เมื่อสะดวก' }); });
  sw.addEventListener('message', (e) => { const m = e.data; if (m?.t === 'core-progress' && useUpdate.getState().kind === 'loading') set({ progress: m.done / m.total }); });
  try { reg = await sw.register(`${ROOT}sw.js`, { scope: ROOT, updateViaCache: 'none' }); } catch (e) { set({ kind: 'error', msg: `เตรียมใช้งานออฟไลน์ไม่ได้ ${(e as Error).message}` }); return; }
  if (reg.waiting && sw.controller) void waiting(); if (reg.installing) follow(reg.installing); reg.addEventListener('updatefound', () => { if (reg!.installing) follow(reg!.installing); });
  const look = () => { if (navigator.onLine && !document.hidden && Date.now() - useUpdate.getState().at > 3600e3) void checkUpdate(true); };
  setTimeout(look, 4000); setInterval(look, 900e3); window.addEventListener('online', look); document.addEventListener('visibilitychange', look);
}
/** reload by hand after saving; used by a window that was left on an old version */
export async function reopen() { try { await secure(); location.reload(); } catch (e) { toast({ kind: 'bad', text: 'ยังไม่เปิดใหม่ เพราะบันทึกงานไม่สำเร็จ', sub: (e as Error).message }); } }
