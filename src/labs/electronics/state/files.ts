// Experiments of this lab: the built-in library, worksheets the user added, and new projects made from them.
import { getKv, putBlob, saveProject, setKv } from '@sdk';
import { emptyBench, newId } from '../core/types';
import { type Experiment, readExperiment } from '../exp/format';
import { LIBRARY } from '../exp/library';
import { type Mode, type Project, newProject } from './project';

let custom: Experiment[] = []; let loaded: Promise<Experiment[]> | null = null;
// the list is shared by all labs and may come from an imported file: take only what this lab can run
const mine = (l: unknown[]) => l.flatMap((x) => { try { return [readExperiment(x)]; } catch { return []; } });
export const loadCustom = () => (loaded ??= getKv<unknown[]>('experiments').then((x) => (custom = mine(x ?? []))).catch(() => custom));
if (typeof window !== 'undefined') window.addEventListener('labverse-sheets', () => { loaded = null; });
export const allExperiments = () => [...LIBRARY, ...custom];
export const findExperiment = (id: string | null) => (id ? allExperiments().find((e) => e.id === id) ?? null : null);
const store = async (f: (l: { id: string }[]) => { id: string }[]) => setKv('experiments', f((await getKv<{ id: string }[]>('experiments')) ?? []));
export async function addCustom(e: Experiment) {
  await loadCustom(); if (LIBRARY.some((x) => x.id === e.id)) e = { ...e, id: `${e.id}-teacher` };
  custom = [...custom.filter((x) => x.id !== e.id), e]; await store((l) => [...l.filter((x) => x.id !== e.id), e]); return e;
}
export async function removeCustom(id: string) { custom = custom.filter((x) => x.id !== id); await store((l) => l.filter((x) => x.id !== id)); }
export async function importExperiment(f: File) { let raw: unknown; try { raw = JSON.parse(await f.text()); } catch { throw new Error('ไฟล์นี้ไม่ใช่ JSON ที่อ่านได้'); } return addCustom(readExperiment(raw)); }

export async function startProject(e: Experiment | null, mode: Mode): Promise<Project> {
  const p = newProject({ mode, exp: e?.id ?? null, ...(e ? {} : { bench: emptyBench() }),  name: e ? e.title : `โต๊ะทดลอง ${new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}` });
  p.progress.hints = mode === 'guided' || mode === 'sandbox'; await saveProject(p); return p;
}

// ---------------------------------------------------------------- worksheets shown in the lab
export const DOC_TYPES = '.pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown,image/*,application/pdf,text/plain,text/markdown';
export async function addDoc(project: string, f: File) {
  const ext = f.name.toLowerCase().split('.').pop() ?? '', type = f.type || (ext === 'pdf' ? 'application/pdf' : ext === 'md' || ext === 'markdown' ? 'text/markdown' : 'text/plain');
  const kind = type.startsWith('image/') ? type : ext === 'md' || ext === 'markdown' ? 'text/markdown' : type; if (!/^(image\/(png|jpe?g|webp|gif)|application\/pdf|text\/)/.test(kind)) throw new Error('รองรับ PDF รูปภาพ ข้อความ และ Markdown');
  if (f.size > 40e6) throw new Error('ไฟล์ใหญ่เกิน 40 MB'); const id = newId('D'); await putBlob({ id, project, name: f.name, type: kind, t: Date.now(), data: f }); return { id, name: f.name, type: kind };
}
