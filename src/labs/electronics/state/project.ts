import type { Grade } from '../exp/grade';
import { type Bench, defaultBench, newId } from '../core/types';
import { PARTS } from '../core/parts';
import { RANGE } from '../core/meterRanges';
import { GEN_MODELS } from '../core/profiles';
import { CABLE_ENDS } from '../core/points';
import { DEVICE_IDS, tidy } from '../core/place';

export type Mode = 'sandbox' | 'guided' | 'exam' | 'trouble';
/** how much the lab helps with handling. It never changes what is measured. */
export type Assist = 'beginner' | 'realistic' | 'exam';
export interface CamState { mode: 'bench' | 'first' | 'top' | 'focus'; focus: string | null; target: [number, number, number]; yaw: number; pitch: number; dist: number }
/** one line of the notebook. `source` is never changed after the line is created. */
export interface Row { id: string; t: number; label: string; value: number | null; unit: string; source: 'sim' | 'real' | 'calc'; theory: number | null; note: string; /** table line of the experiment */ key?: string; /** typed by the user instead of copied from an instrument */ hand?: boolean }
export interface Shot { id: string; kind: 'scope' | 'bench' | 'graph'; t: number; name: string }
export interface Doc { id: string; name: string; type: string }

export interface Project {
  v: 3; lab: 'electronics'; id: string; name: string; created: number; updated: number;
  mode: Mode;
  /** experiment definition id, null for a free bench */
  exp: string | null;
  progress: { step: number; hints: boolean; passed: string[]; answers: Record<string, string>; attempts: number; started: number; finished: number | null; fault: string | null; grade: Grade | null };
  bench: Bench;
  camera: CamState | null;
  rows: Row[]; notes: string; shots: Shot[]; docs: Doc[];
  /** chosen on a free bench or in a worksheet; exams and fault finding are always 'exam' */
  assist?: Assist;
  /** how the cables lay when the bench was saved: nodes of every flexible run in 0.01 cm. Only looks; leaving it out is fine. */
  ropes?: Record<string, number[][]>;
}
export const assistOf = (p: Pick<Project, 'mode' | 'assist'>): Assist => (p.mode === 'exam' || p.mode === 'trouble' ? 'exam' : p.assist ?? 'beginner');
export const newProject = (o: Partial<Project> = {}): Project => ({
  v: 3, lab: 'electronics', id: newId('P'), name: 'โต๊ะทดลองอิสระ', created: Date.now(), updated: Date.now(), mode: 'sandbox', exp: null,
  progress: { step: 0, hints: true, passed: [], answers: {}, attempts: 0, started: Date.now(), finished: null, fault: null, grade: null },
  bench: defaultBench(), camera: null, rows: [], notes: '', shots: [], docs: [], ...o,
});

/** record formats this lab opens. A change of format adds a step to UPGRADE that turns format n into n + 1. */
// 2: ends with a state of their own, legs as contacts, new kinds of cable, instruments in the cupboard. Everything new is optional, so a file
// of format 1 is a valid file of format 2; the number only keeps older labs from opening what they would misread.
// 3: a clip may hold another connector (`@cable:end`). Again nothing changes in an older file.
export const FORMAT = 3;
export const UPGRADE: Record<number, (p: any) => any> = { 1: (p) => p, 2: (p) => p };
export function upgrade(raw: any, to = FORMAT, steps = UPGRADE): any {
  let p = raw; while (p.v < to) { const f = steps[p.v], v = p.v; if (!f) throw new Error(`ไม่มีวิธีแปลงโปรเจกต์รูปแบบ ${v}`); p = { ...f(structuredClone(p)), v: v + 1 }; } return p;
}

/** a device setting of the wrong kind falls back to the default: a knob may not stand on a word */
function sound<T>(d: T, v: unknown): T {
  if (Array.isArray(d)) return (d.length ? (Array.isArray(v) && v.length === d.length ? d.map((x, i) => sound(x, v[i])) : d) : Array.isArray(v) ? v.filter((x) => typeof x === 'string') : d) as T;
  if (d && typeof d === 'object') { const o: any = { ...(v as object) }; for (const k of Object.keys(d)) o[k] = sound((d as any)[k], (v as any)?.[k]); return o; }
  return typeof v === typeof d && (typeof v !== 'number' || Number.isFinite(v)) ? (v as T) : d;
}
/** and a switch may only stand where the instrument has a position */
const one = <T extends object, K extends keyof T>(o: T, k: K, l: readonly unknown[], d: T[K]) => { if (!l.includes(o[k])) o[k] = d; };
function settle(b: Bench) {
  const d = defaultBench(); for (const k of ['place', 'trainer', 'scope', 'gen', 'meter', 'sim'] as const) (b as any)[k] = sound(d[k], b[k]); for (const id of DEVICE_IDS) if (b.place[id].away !== true) delete b.place[id].away;
  const { trainer: t, scope: s, gen: g, meter: m } = b, chan = [0, 1, 2, 3]; one(m, 'range', [...RANGE.keys()], 'OFF'); one(t, 'cntMode', ['freq', 'th', 'tl'], 'freq'); one(t, 'fgWave', ['sine', 'square', 'triangle'], 'sine');
  for (const c of s.ch) { one(c, 'coupling', ['DC', 'AC', 'GND'], 'DC'); one(c, 'probe', [1, 10, 100], 10); } one(s, 'run', ['run', 'stop', 'single'], 'run'); one(s, 'acq', ['normal', 'average'], 'normal'); one(s, 'sel', chan, 0); one(s.trig, 'src', chan, 0); one(s.trig, 'slope', ['rise', 'fall', 'both'], 'rise'); s.trig.holdoff = Math.min(10, Math.max(2e-8, s.trig.holdoff)); one(s.trig, 'mode', ['auto', 'normal'], 'auto'); one(s.cursor, 'mode', ['off', 'time', 'volt'], 'off'); one(s.cursor, 'src', chan, 0); one(s.math, 'op', ['+', '-', '×'], '-'); one(s.math, 'a', chan, 0); one(s.math, 'b', chan, 1);
  for (const c of g.ch) { one(c, 'wave', ['sine', 'square', 'ramp', 'pulse', 'noise'], 'sine'); one(c, 'load', ['HighZ', '50'], 'HighZ'); } one(g, 'model', GEN_MODELS.map((x) => x.key), 'HDG3022B'); one(g, 'sel', [0, 1], 0); one(g, 'menu', ['wave', 'setting', 'utility'], 'wave');
}

/** Read a project written by this or an older version; anything missing gets its default value. The record in the database is not touched. */
export function readProject(raw: unknown): Project {
  let r = raw as Partial<Project> | null;
  if (r && typeof r === 'object' && r.lab && r.lab !== 'electronics') throw new Error('โปรเจกต์นี้เป็นของแล็บอื่น');
  if (r && typeof r === 'object' && Number.isInteger(r.v) && r.v! > FORMAT) throw new Error('โปรเจกต์นี้บันทึกจากแล็บรุ่นที่ใหม่กว่า อัปเดตแล็บก่อนแล้วเปิดอีกครั้ง');
  if (r && typeof r === 'object' && Number.isInteger(r.v) && r.v! >= 1) r = upgrade(r) as Partial<Project>;
  if (!r || typeof r !== 'object' || r.v !== FORMAT || !r.bench || !Array.isArray(r.bench.parts) || !Array.isArray(r.bench.cables)) throw new Error('ไฟล์นี้ไม่ใช่โปรเจกต์ LABVERSE หรือเป็นเวอร์ชันที่ไม่รู้จัก');
  const base = newProject(), fill = (d: any, v: any): any => {
    if (v === undefined) return d;
    if (d && typeof d === 'object' && !Array.isArray(d) && v && typeof v === 'object' && !Array.isArray(v)) { const o: any = { ...v }; for (const k of Object.keys(d)) o[k] = fill(d[k], v[k]); return o; }
    return v;
  };
  const p: Project = fill(base, r), num = (x: unknown) => x === undefined || x === null || (typeof x === 'number' && Number.isFinite(x));
  // a damaged or hand-edited file must not take the lab down: keep only what the lab knows
  settle(p.bench); p.bench.parts = p.bench.parts.filter((x) => { const d = PARTS.get(x?.type); return !!d && typeof x.id === 'string' && Array.isArray(x.pins) && x.pins.length === d.pins.length && num(x.value) && num(x.tol) && (!d.variants || d.variants.some((v) => v.key === x.variant)); });
  p.bench.cables = p.bench.cables.filter((x) => typeof x?.id === 'string' && !!CABLE_ENDS[x.kind] && Array.isArray(x.ends) && x.ends.length === CABLE_ENDS[x.kind].length && x.ends.every((e) => e && (e.at === null || typeof e.at === 'string')) && num(x.len));
  tidy(p.bench); if (p.assist && !['beginner', 'realistic', 'exam'].includes(p.assist)) delete p.assist; if (p.ropes && (typeof p.ropes !== 'object' || Object.values(p.ropes).some((x) => !Array.isArray(x)))) delete p.ropes;
  for (const k of ['rows', 'shots', 'docs'] as const) if (!Array.isArray(p[k])) p[k] = [] as never;
  p.rows = p.rows.filter((x) => typeof x?.label === 'string' && num(x.value)); p.name = String(p.name).slice(0, 120); return p;
}
