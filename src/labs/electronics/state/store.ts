// Application state. The bench is replaced, never mutated, so undo is a list of references and
// the 3D scene and the simulator can both be derived from it.
import { type Prefs, type Toast, saveSettings as store, toast, useSettings } from '@sdk';
import { create } from 'zustand';
import { type Bench, type Cable, type CableKind, type DeviceId, type Part, defaultBench, newId } from '../core/types';
import { CABLE_ENDS, CABLE_INFO } from '../core/points';
import { clearFrom, findPlace, nextNo, restSpot, stow, tidy } from '../core/place';
import { PARTS } from '../core/parts';
import { type CamState, type Project, type Row, newProject } from './project';

export type Hold =
  | { kind: 'part'; id: string; rot: number; fresh: boolean }
  | { kind: 'lead'; id: string; pin: number; fresh: boolean }
  | { kind: 'end'; id: string; end: number; fresh: boolean };
export type Sel = { kind: 'part' | 'cable' | 'device'; id: string; /** the connector asked about */ end?: number } | null;
/** the shell's settings and this lab's own */
export interface Settings extends Prefs { showRow: boolean; warnings: boolean; /** a needle stays where it touches when the finger lets go */ probeHold: boolean; /** after one jumper is in, take up its other end and then the next jumper */ chain: boolean }

interface State {
  project: Project;
  past: Bench[]; future: Bench[];
  hold: Hold | null; before: Bench | null; sel: Sel;
  /** kind and colour to keep producing after one wire is finished */
  repeat: { kind: CableKind; color: string } | null;
  cam: { mode: CamState['mode']; focus: string | null; seq: number };
  arrange: boolean;
  settings: Settings;
  dirty: number;
  set: (p: Partial<State>) => void;
  /** change the bench. `key` groups a drag into one undo step; null leaves history alone. */
  edit: (f: (b: Bench) => void, key?: string | null) => void;
  patch: (f: (p: Project) => void) => void;
  undo: () => void; redo: () => void;
  takePart: (type: string, o?: Partial<Part>) => void;
  takeCable: (kind: CableKind, color: string, o?: { repeat?: boolean; len?: number }) => void;
  /** an instrument into the cupboard, or out of it to a free place */
  store: (id: DeviceId, away: boolean) => boolean;
  pick: (h: Hold) => void;
  drop: () => void; cancel: () => void;
  remove: (s: NonNullable<Sel>) => void;
  open: (p: Project) => void;
  look: (mode: CamState['mode'], focus?: string | null) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  addRow: (r: Partial<Row> & Pick<Row, 'label' | 'unit' | 'source'>) => void;
}

let lastKey = '', lastT = 0;
const withOwn = (s: Prefs): Settings => ({ showRow: true, warnings: true, probeHold: true, chain: false, ...s });
export const saveSettings = (s: Partial<Settings>) => store(s);

/** the screen stands upright, like a phone in the hand */
const tall = () => typeof innerWidth === 'number' && innerWidth < innerHeight * 0.8;
const tolerance = (t = 0) => +(1 + (Math.random() * 2 - 1) * t * 0.8).toFixed(4);

export const useLab = create<State>()((set, get) => ({
  project: newProject(), past: [], future: [], hold: null, before: null, sel: null, repeat: null,
  cam: { mode: 'bench', focus: null, seq: 0 }, arrange: false, settings: withOwn(useSettings.getState()), dirty: 0,
  set: (p) => set(p),
  edit(f, key = '') {
    const { project, past } = get(), b = structuredClone(project.bench);
    f(b); const fell = tidy(b);
    const now = performance.now(), same = !!key && key === lastKey && now - lastT < 900;
    if (key !== null) { lastKey = key; lastT = now; }
    set({ project: { ...project, bench: b, updated: Date.now() }, dirty: get().dirty + 1, ...(key === null || same ? {} : { past: [...past.slice(-199), project.bench], future: [] }) });
    if (fell) toast({ kind: 'info', text: fell > 1 ? `คลิป ${fell} ตัวหลุดออก` : 'คลิปหลุดออก', sub: 'ขา ปลั๊ก หรือปลายสายที่คลิปจับอยู่ถูกถอดไป' });
  },
  patch(f) { const p = { ...get().project }; f(p); p.updated = Date.now(); set({ project: p, dirty: get().dirty + 1 }); },
  undo() { const { past, future, project, hold } = get(); if (hold) return get().cancel(); const b = past[past.length - 1]; if (!b) return; lastKey = ''; set({ past: past.slice(0, -1), future: [project.bench, ...future], project: { ...project, bench: b, updated: Date.now() }, sel: null, dirty: get().dirty + 1 }); },
  redo() { const { past, future, project } = get(); if (!future.length || get().hold) return; lastKey = ''; set({ future: future.slice(1), past: [...past, project.bench], project: { ...project, bench: future[0], updated: Date.now() }, sel: null, dirty: get().dirty + 1 }); },
  takePart(type, o = {}) {
    if (get().hold) get().cancel();
    const d = PARTS.get(type)!, p: Part = { id: newId('u'), type, value: d.def, variant: d.variants?.[0].key, tol: tolerance(d.tol), pins: d.pins.map(() => null), rest: restSpot(get().project.bench, tall()), ...o };
    const before = get().project.bench;
    get().edit((b) => { b.parts.push(p); }, null);
    set({ hold: { kind: 'part', id: p.id, rot: 0, fresh: true }, before, sel: null, repeat: null });
  },
  takeCable(kind, color, { repeat = false, len } = {}) {
    if (get().hold) get().cancel();
    const before = get().project.bench, s = restSpot(before, tall()), c: Cable = { id: newId('w'), kind, color, no: nextNo(before, kind), ends: CABLE_ENDS[kind].map((_, i) => ({ at: null, rest: [s[0] + i * 3, 0, s[2] + i * 2] as [number, number, number] })), ...(kind === 'jumper' ? {} : { len: len ?? CABLE_INFO[kind].len[0] }), ...(kind === 'probe' ? { atten: 10 as const } : {}) };
    get().edit((b) => { b.cables.push(c); }, null);
    set({ hold: { kind: 'end', id: c.id, end: 0, fresh: true }, before, sel: null, repeat: repeat ? { kind, color } : null });
  },
  store(id, away) {
    const { project, edit } = get(); if (get().hold) get().cancel(); if (away) { edit((b) => stow(b, id)); return true; }
    const p = findPlace(project.bench.place, id, project.bench.place[id]); if (!p) { toast({ kind: 'warn', text: 'โต๊ะไม่มีที่ว่างพอ', sub: 'ย้ายหรือเก็บเครื่องมืออื่นก่อน' }); return false; }
    edit((b) => { b.place[id] = p; clearFrom(b, () => false); }); return true;
  },
  pick(h) { set({ hold: h, before: get().project.bench, sel: null }); },
  /** finish a hold: the state from before it becomes one undo step */
  drop() { const { before, past } = get(); lastKey = ''; set({ hold: null, before: null, ...(before ? { past: [...past.slice(-199), before], future: [] } : {}) }); },
  cancel() {
    const { hold, before, project } = get();
    if (!hold) return;
    const cur = project.bench; let b = before ?? cur;
    // a new wire with one end already plugged keeps that end on the bench state it started from
    if (before && hold.fresh) b = before;
    set({ hold: null, before: null, repeat: null, project: { ...project, bench: { ...b, trainer: cur.trainer, scope: cur.scope, gen: cur.gen, meter: cur.meter, sim: cur.sim }, updated: Date.now() }, dirty: get().dirty + 1 });
  },
  remove(s) { if (s.kind === 'device') { get().store(s.id as DeviceId, true); set({ sel: null }); return; } get().edit((b) => { if (s.kind === 'part') b.parts = b.parts.filter((p) => p.id !== s.id); else b.cables = b.cables.filter((c) => c.id !== s.id); }); set({ sel: null }); },
  open(p) { lastKey = ''; set({ project: p, past: [], future: [], hold: null, before: null, sel: null, repeat: null, arrange: false, dirty: 0, cam: { mode: p.camera?.mode ?? 'bench', focus: p.camera?.focus ?? null, seq: get().cam.seq + 1 } }); },
  look(mode, focus = null) { set({ cam: { mode, focus, seq: get().cam.seq + 1 } }); },
  toast,
  addRow(r) { get().patch((p) => { p.rows = [...p.rows, { id: newId('r'), t: Date.now(), value: null, theory: null, note: '', ...r }]; }); },
}));

useSettings.subscribe((s) => useLab.setState({ settings: withOwn(s) }));

export { capacity, occupancy } from '../core/place';
export const freshBench = defaultBench;
