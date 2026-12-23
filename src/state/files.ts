// Projects in and out of the device, whatever lab they belong to. Nothing here uses the network, and nothing here
// looks inside the lab's part of a record: a project can be copied, exported and restored while its lab is not installed.
import type { ProjectRecord } from '../sdk/contract';
import { type BlobRec, getKv, listProjects, loadProject, projectBlobs, putBlob, saveProject, setKv } from './db';

export const newId = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
/** projects written before labs were modules are all from this one */
export const labOf = (p: ProjectRecord) => p.lab ?? 'electronics';

const FORMAT = 'labverse-project';
export const b64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b); });
export const unb64 = (s: string, type: string) => { const d = atob(s), u = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) u[i] = d.charCodeAt(i); return new Blob([u], { type }); };

/** the shared part must make sense before a record from a file goes into the database */
export function readRecord(raw: unknown): ProjectRecord {
  const r = raw as ProjectRecord | null, list = (x: unknown) => (Array.isArray(x) ? x.filter((y) => typeof y?.id === 'string') : []);
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || !Number.isInteger(r.v) || typeof (r.lab ?? '') !== 'string') throw new Error('ไฟล์นี้ไม่ใช่โปรเจกต์ LABVERSE หรือข้อมูลเสียหาย');
  const t = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : Date.now());
  return { ...r, name: String(r.name ?? 'ไม่มีชื่อ').slice(0, 120), created: t(r.created), updated: t(r.updated), shots: list(r.shots), docs: list(r.docs) };
}

/** worksheets a teacher added live in one list shared by the labs */
interface Sheet { id: string; origin?: string }
const sheets = async () => (await getKv<Sheet[]>('experiments')) ?? [];
export async function addSheet(e: Sheet) { const l = await sheets(); if (!l.some((x) => x.id === e.id)) { await setKv('experiments', [...l, e]); window.dispatchEvent(new Event('labverse-sheets')); } }

export interface Packed { format: typeof FORMAT; v: 1; app?: string; project: ProjectRecord; blobs: (Omit<BlobRec, 'data'> & { data: string })[]; experiment?: Sheet; /** the circuit as solver input, for reading elsewhere; not used when the file is opened again */ netlist?: string }
export async function pack(p: ProjectRecord, netlist?: string): Promise<Packed> {
  const blobs = await Promise.all((await projectBlobs(p.id)).map(async ({ data, ...b }) => ({ ...b, data: await b64(data) }))), e = p.exp ? (await sheets()).find((x) => x.id === p.exp) : undefined;
  return { format: FORMAT, v: 1, app: __APP_VERSION__, project: p, blobs, experiment: e, netlist };
}
export const packProject = async (p: ProjectRecord, netlist?: string) => new Blob([JSON.stringify(await pack(p, netlist))], { type: 'application/json' });
export function readPacked(raw: any): Packed {
  if (raw?.format !== FORMAT) throw new Error('ไฟล์นี้ไม่ใช่โปรเจกต์ LABVERSE'); if (raw.v !== 1) throw new Error('ไฟล์นี้มาจาก LABVERSE รุ่นที่ใหม่กว่า อัปเดตแอปก่อนแล้วเปิดอีกครั้ง');
  const ok = (b: any) => typeof b?.id === 'string' && typeof b.data === 'string' && typeof b.type === 'string'; return { ...raw, project: readRecord(raw.project), blobs: Array.isArray(raw.blobs) ? raw.blobs.filter(ok) : [] };
}
export const openBlobs = (x: Packed): BlobRec[] => x.blobs.map((b) => ({ ...b, name: String(b.name ?? ''), t: Number(b.t) || Date.now(), project: x.project.id, data: unb64(b.data, b.type) }));
export async function unpackProject(text: string): Promise<ProjectRecord> {
  let raw: unknown; try { raw = JSON.parse(text); } catch { throw new Error('ไฟล์นี้ไม่ใช่โปรเจกต์ LABVERSE'); }
  const x = readPacked(raw); if (x.experiment && typeof x.experiment.id === 'string') await addSheet(x.experiment); return copyInto(x.project, openBlobs(x), x.project.name);
}
/** store under new ids so nothing existing is replaced; pictures go in first, so a full disk never leaves a project without them */
export async function copyInto(p: ProjectRecord, blobs: BlobRec[], name: string): Promise<ProjectRecord> {
  const id = newId('P'), map = new Map<string, string>(); for (const b of blobs) { const n = b.id === `T${p.id}` ? `T${id}` : newId('S'); map.set(b.id, n); await putBlob({ ...b, id: n, project: id }); }
  const re = (l: { id: string }[] = []) => l.filter((x) => map.has(x.id)).map((x) => ({ ...x, id: map.get(x.id)! }));
  const n: ProjectRecord = { ...structuredClone(p), id, name, created: Date.now(), updated: Date.now(), shots: re(p.shots), docs: re(p.docs) }; await saveProject(n); return n;
}
export async function duplicateProject(id: string) { const p = await loadProject(id); if (!p) throw new Error('ไม่พบโปรเจกต์'); return copyInto(p, await projectBlobs(id), `${p.name} (สำเนา)`); }
export const recent = listProjects;

// ---------------------------------------------------------------- handing a file to the user
export const native = () => !!(globalThis as any).Capacitor?.isNativePlatform?.();
export async function saveFile(name: string, data: Blob): Promise<string> {
  const safe = name.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90);
  if (native()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const r = await Filesystem.writeFile({ path: `export/${safe}`, data: await b64(data), directory: Directory.Cache, recursive: true }); await Share.share({ title: safe, files: [r.uri] }).catch((e: Error) => { if (!/cancel/i.test(e.message)) throw e; }); return safe;
  }
  const u = URL.createObjectURL(data), a = document.createElement('a'); a.href = u; a.download = safe; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); return safe;
}
/** Phones know files only by MIME type and would grey out .labverse files, so there everything is offered; the reader checks what was chosen. */
export function pickFile(accept: string): Promise<File | null> {
  const all = native() || matchMedia('(pointer: coarse)').matches;
  return new Promise((ok) => {
    // in the page while the chooser is open: a loose element may be thrown away before it answers
    const i = document.createElement('input'), end = (f: File | null) => { i.remove(); ok(f); }; i.type = 'file'; i.hidden = true; if (!all || !accept.startsWith('.labverse')) i.accept = accept;
    i.onchange = () => end(i.files?.[0] ?? null); i.addEventListener('cancel', () => end(null)); document.body.append(i); i.click();
  });
}
