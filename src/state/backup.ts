// One file with everything the user made: projects with their pictures and documents, worksheets they added, and
// settings. The file is a list of JSON lines, so a large collection is written and read piece by piece, and damage to
// one line costs one project. Restoring never replaces anything that is on the device.
import type { ProjectRecord } from '../sdk/contract';
import { getKv, listProjects, loadProject, putBlob, saveProject } from './db';
import { type Packed, addSheet, copyInto, openBlobs, pack, readPacked } from './files';
import { sha256 } from './labs';
import { saveSettings, useSettings } from './settings';

type Line = { t: 'head'; format: 'labverse-backup'; v: 1; app: string; at: number; projects: number } | { t: 'settings'; value: Record<string, unknown> } | { t: 'sheet'; value: { id: string } } | { t: 'project'; value: Packed } | { t: 'end'; sums: string[] };
const enc = new TextEncoder(), sum = async (s: string) => (await sha256(enc.encode(s))).slice(0, 24);

export async function makeBackup(progress: (done: number, total: number) => void = () => {}): Promise<{ data: Blob; projects: number }> {
  const parts: Blob[] = [], sums: string[] = [], add = async (l: Line) => { const s = JSON.stringify(l); if (l.t !== 'end') sums.push(await sum(s)); parts.push(new Blob([s, '\n'])); };
  const list = await listProjects(); await add({ t: 'head', format: 'labverse-backup', v: 1, app: __APP_VERSION__, at: Date.now(), projects: list.length });
  await add({ t: 'settings', value: { ...useSettings.getState() } }); for (const e of (await getKv<{ id: string }[]>('experiments')) ?? []) await add({ t: 'sheet', value: e });
  let n = 0; for (const p of list) { await add({ t: 'project', value: await pack(p) }); progress(++n, list.length); } await add({ t: 'end', sums });
  return { data: new Blob(parts, { type: 'application/x-ndjson' }), projects: list.length };
}

async function* lines(f: Blob) { const rd = f.stream().pipeThrough(new TextDecoderStream()).getReader(); let rest = ''; for (;;) { const { done, value } = await rd.read(); if (done) break; const l = (rest + value).split('\n'); rest = l.pop()!; yield* l; } if (rest) yield rest; }
/** the same project: made at the same moment under the same id and last changed at the same moment */
const same = (a: ProjectRecord, b: ProjectRecord) => a.updated === b.updated && a.created === b.created;

export interface Restored { added: number; copied: number; same: number; damaged: number; /** the end of the file is missing */ short: boolean }
export async function restoreBackup(f: Blob, progress: (done: number, total: number) => void = () => {}): Promise<Restored> {
  // the check sums are in the last line: read the file once for them, then again for the contents
  let end: string[] | null = null, first = true, count = 0;
  for await (const s of lines(f)) { if (first) { first = false; let h: any; try { h = JSON.parse(s); } catch { /* below */ } if (h?.format !== 'labverse-backup') throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของ LABVERSE'); if (h.v !== 1) throw new Error('ไฟล์นี้มาจาก LABVERSE รุ่นที่ใหม่กว่า อัปเดตแอปก่อน'); count = Number(h.projects) || 0; } if (s.startsWith('{"t":"end"')) try { end = JSON.parse(s).sums; } catch { /* cut off */ } }
  const out: Restored = { added: 0, copied: 0, same: 0, damaged: 0, short: !Array.isArray(end) }; let i = 0, n = 0;
  for await (const s of lines(f)) {
    const k = i++; if (!s.trim() || s.startsWith('{"t":"end"')) continue; let l: Line; try { if (end && end[k] !== (await sum(s))) throw new Error(); l = JSON.parse(s); } catch { out.damaged++; continue; }
    if (l.t === 'sheet' && typeof l.value?.id === 'string') await addSheet(l.value);
    if (l.t === 'settings' && l.value && typeof l.value === 'object') { const { quality: _q, autoRes: _a, ...own } = l.value; saveSettings(own); } // picture quality belongs to the device, not to the person
    if (l.t !== 'project') continue; let x: Packed; try { x = readPacked(l.value); } catch { out.damaged++; continue; }
    const p = x.project, old = await loadProject(p.id); if (x.experiment && typeof x.experiment.id === 'string') await addSheet(x.experiment);
    if (old && same(old, p)) out.same++; else if (old) { await copyInto(p, openBlobs(x), `${p.name} (จากไฟล์สำรอง)`); out.copied++; } else { for (const b of openBlobs(x)) await putBlob(b); await saveProject(p); out.added++; }
    progress(++n, count);
  }
  return out;
}
