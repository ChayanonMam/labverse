// LABVERSE Experiment Definition Format, version 1. An experiment is plain JSON: the 20 built-in ones and a
// teacher's own worksheets go through the same reader. docs/EXPERIMENT_FORMAT.md describes it.
import { type Bench, type Cable, type CableKind, type DeviceId, type Part, defaultBench } from '../core/types';
import { offsetHole } from '../core/board';
import { PARTS } from '../core/parts';
import { CABLE_ENDS, groupOf } from '../core/points';
import { setPath } from '../engine/bench-eval';

/** A conductor: a terminal or hole ("m.p5", "t0.10.a"), "earth", a pin of a part ("@NE555.3"), or a free name used in `circuit` ("X"). */
export type Net = string;
export type StatKey = 'mean' | 'rms' | 'min' | 'max' | 'vpp' | 'freq' | 'duty';
export interface NetPart { t: string | string[]; v?: number; variant?: string; pins: Net[] }
export interface Run { set?: Record<string, unknown>; settle: number; window?: number }
export interface Reading { run?: Run[]; at: [Net, Net]; stat: StatKey; k?: number }

export type Check =
  | { k: 'is'; path: string; eq?: unknown; in?: unknown[]; min?: number; max?: number; has?: string }
  /** the wiring is electrically the same as the named circuit */
  | { k: 'net'; use?: string }
  /** the signal end of the lead plugged into `jack` touches this conductor */
  | { k: 'on'; jack: string; net: Net }
  /** a value for this table line is in the notebook */
  | { k: 'row'; key: string }
  /** drive the user's own circuit and measure it */
  | { k: 'sim'; run: Run[]; expect: { step: number; at: [Net, Net]; stat: StatKey; min?: number; max?: number }[] }
  /** every input combination: bit i of the row number is in[i]; rows[j] lists output j as 0, 1 or x */
  | { k: 'truth'; in: string[]; out: { at: [Net, Net]; hi?: number; lo?: number }[]; rows: string[] }
  /** clocked logic: one string of 0, 1, x per step */
  | { k: 'seq'; out: Net[]; steps: { set: Record<string, unknown>; want: string }[] };

export interface Step { text: string; hint?: string; need: Check[]; stage?: number; view?: DeviceId | 'top' | 'bench' }
export interface Line {
  key: string; label: string; unit: string; theory: number;
  /** accepted difference, percent */
  tol: number;
  formula?: string; stage?: number;
  /** instrument the value can be copied from: "meter", "counter:freq", "scope:vpp:0", "scope:dt" */
  from?: string;
  /** how the grader measures the same quantity on the user's circuit */
  how?: Reading;
}
export type SeedPart = [type: string, at: string | (string | null)[], o?: Partial<Part>];
export interface Seed { base?: number; parts?: SeedPart[]; wires?: [string, string, string?][]; cables?: { kind: CableKind; ends: (string | null)[]; atten?: 1 | 10; color?: string }[]; drop?: { parts?: number[]; cables?: number[] }; set?: Record<string, unknown> }
export interface Experiment {
  format: 'labverse-experiment'; v: 1;
  id: string; no?: number; title: string; group: 'instrument' | 'analog' | 'semi' | 'digital' | 'custom'; minutes: number;
  /** "proposed": written for LABVERSE, not an official curriculum. "teacher": imported. */
  origin: 'proposed' | 'teacher'; author?: string;
  summary: string; goals: string[]; theory: string[]; formulas?: string[]; safety: string[];
  equipment: DeviceId[]; need: [type: string, count: number, value?: number | string][];
  circuits?: Record<string, NetPart[]>;
  steps: Step[]; table: Line[];
  /** what a finished circuit must do; used by exams, troubleshooting and the last guided step */
  verify: { label: string; check: Check; weight?: number }[];
  /** reference solution, one bench per stage; later stages may start from an earlier one */
  stages: Seed[];
  /** the stage `verify` describes, default the last one */
  final?: number;
}

const RED = '#c02a2a', BLACK = '#1c1e20';
export const finalStage = (e: Experiment) => e.final ?? e.stages.length - 1;
export function seedBench(stages: Seed[], n = stages.length - 1): Bench {
  const s = stages[n], b = s.base !== undefined ? seedBench(stages, s.base) : defaultBench();
  if (s.drop?.parts) b.parts = b.parts.filter((_, i) => !s.drop!.parts!.includes(i));
  if (s.drop?.cables) b.cables = b.cables.filter((_, i) => !s.drop!.cables!.includes(i));
  const id = (k: string) => `${k}s${n}_${b.parts.length + b.cables.length}`, rest = (i: number): [number, number, number] => [42 + (i % 4) * 5, 0, 2 + Math.floor((i % 24) / 4) * 4.4];
  for (const [type, at, o] of s.parts ?? []) {
    const d = PARTS.get(type); if (!d) throw new Error(`ไม่รู้จักชิ้นส่วน ${type}`);
    const pins = Array.isArray(at) ? at : d.foot.map(([r, c]) => offsetHole(at, r, c));
    if (pins.some((p) => p === undefined || (p === null && !Array.isArray(at)))) throw new Error(`${type} วางที่ ${at} ไม่ได้`);
    pins.forEach((p) => p && groupOf(p)); b.parts.push({ id: id('u'), type, value: d.def, variant: d.variants?.[0].key, tol: 1, pins, rest: rest(b.parts.length), ...o });
  }
  const cable = (kind: CableKind, ends: (string | null)[], color: string, atten?: 1 | 10) => {
    if (ends.length !== CABLE_ENDS[kind].length) throw new Error(`สาย ${kind} ต้องมี ${CABLE_ENDS[kind].length} ปลาย`);
    ends.forEach((p) => p && groupOf(p)); const r = rest(b.cables.length), c: Cable = { id: id('w'), kind, color, ends: ends.map((at, i) => ({ at, rest: [r[0] + i * 3, 0, r[2] + i * 2] as [number, number, number] })) };
    if (kind === 'probe') c.atten = atten ?? 10; b.cables.push(c);
  };
  for (const [p, q, color] of s.wires ?? []) cable('jumper', [p, q], color ?? (/m\.gnd|\.n\./.test(p + q) ? BLACK : /m\.(p5|pv)|\.p\./.test(p + q) ? RED : '#1e6fb0'));
  for (const c of s.cables ?? []) cable(c.kind, c.ends, c.color ?? (c.kind === 'testlead' ? (c.ends[0] === 'd.com' ? BLACK : RED) : c.kind === 'probe' ? '#ffe14a' : c.kind === 'bncclip' ? RED : BLACK), c.atten);
  for (const [k, v] of Object.entries(s.set ?? {})) setPath(b, k, structuredClone(v));
  return b;
}

const str = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
/** Check an imported definition. Every message says where the problem is. */
export function readExperiment(raw: unknown): Experiment {
  const e = raw as Experiment, bad = (m: string): never => { throw new Error(`ใบงานไม่ถูกต้อง: ${m}`); };
  if (!e || typeof e !== 'object' || e.format !== 'labverse-experiment') bad('ไม่พบ format "labverse-experiment"');
  if (e.v !== 1) bad(`เวอร์ชัน ${String(e.v)} ยังไม่รองรับ`);
  for (const k of ['id', 'title', 'summary'] as const) if (!str(e[k])) bad(`ต้องมี ${k}`);
  if (!/^[\w-]{1,60}$/.test(e.id)) bad('id ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข _ และ -');
  const o: Experiment = { ...e, origin: 'teacher', group: 'custom', minutes: Number(e.minutes) || 60, goals: e.goals ?? [], theory: e.theory ?? [], safety: e.safety ?? [], equipment: e.equipment ?? ['trainer'], need: e.need ?? [], steps: e.steps ?? [], table: e.table ?? [], verify: e.verify ?? [], stages: e.stages ?? [] };
  for (const k of ['goals', 'theory', 'safety', 'equipment', 'need', 'steps', 'table', 'verify', 'stages'] as const) if (!Array.isArray(o[k])) bad(`${k} ต้องเป็นรายการ`);
  if (!o.steps.length && !o.table.length) bad('ต้องมี steps หรือ table อย่างน้อยหนึ่งรายการ');
  const KINDS = ['is', 'net', 'on', 'row', 'sim', 'truth', 'seq'], ck = (c: Check, at: string) => { if (!c || !KINDS.includes(c.k)) bad(`${at}: ไม่รู้จักการตรวจแบบ "${String(c?.k)}"`); if (c.k === 'net' && !o.circuits?.[c.use ?? 'main']) bad(`${at}: ไม่มีวงจร "${c.use ?? 'main'}" ใน circuits`); };
  o.steps.forEach((s, i) => { if (!str(s?.text)) bad(`steps[${i}] ต้องมี text`); s.need ??= []; s.need.forEach((c) => ck(c, `steps[${i}]`)); });
  o.table.forEach((l, i) => { if (!str(l?.key) || !str(l.label) || typeof l.theory !== 'number') bad(`table[${i}] ต้องมี key, label และ theory เป็นตัวเลข`); l.tol = Number(l.tol) || 5; l.unit ??= ''; });
  o.verify.forEach((x, i) => { if (!str(x?.label)) bad(`verify[${i}] ต้องมี label`); ck(x.check, `verify[${i}]`); });
  for (const [n, c] of Object.entries(o.circuits ?? {})) c.forEach((p, i) => { for (const t of [p.t].flat()) if (!PARTS.has(t)) bad(`circuits.${n}[${i}]: ไม่รู้จักชิ้นส่วน ${t}`); if (!Array.isArray(p.pins)) bad(`circuits.${n}[${i}] ต้องมี pins`); });
  if (o.final !== undefined && !o.stages[o.final]) bad('final ต้องเป็นลำดับของ stages');
  try { o.stages.forEach((_, i) => seedBench(o.stages, i)); } catch (x) { bad(`stages: ${(x as Error).message}`); }
  return o;
}
