// Front-panel logic of the waveform generator: what keypad, soft keys and knob do to its settings.
// No 3D or drawing here, so it is covered by unit tests.
import { type GenChannel, type GenState, type GenWave, defaultGen } from './types';
import { GEN_MIN_VPP, GEN_MODELS, genFmax, genPeak } from './profiles';

export type Field = 'freq' | 'amp' | 'offset' | 'phase' | 'duty' | 'symmetry';
export const FIELD: Record<Field, string> = { freq: 'Frequency', amp: 'Amplitude', offset: 'Offset', phase: 'Phase', duty: 'Duty', symmetry: 'Symmetry' };
export const WAVES: GenWave[] = ['sine', 'square', 'ramp', 'pulse', 'noise'];
export const WNAME: Record<GenWave, string> = { sine: 'Sine', square: 'Square', ramp: 'Ramp', pulse: 'Pulse', noise: 'Noise' };
export const fieldsOf = (w: GenWave): Field[] => w === 'noise' ? ['amp', 'offset'] : ['freq', 'amp', 'offset', 'phase', ...(w === 'ramp' ? ['symmetry' as const] : w === 'sine' ? [] : ['duty' as const])];
/** peak-to-peak over RMS of the bare waveform */
const crest = (w: GenWave) => (w === 'sine' ? 2 * Math.SQRT2 : w === 'ramp' ? 2 * Math.sqrt(3) : 2);

export function unitsOf(f: Field, c: GenChannel): { l: string; k: number | ((x: number) => number) }[] {
  const r = crest(c.wave);
  switch (f) {
    case 'freq': return [{ l: 'MHz', k: 1e6 }, { l: 'kHz', k: 1e3 }, { l: 'Hz', k: 1 }, { l: 'mHz', k: 1e-3 }];
    case 'amp': return [{ l: 'Vpp', k: 1 }, { l: 'mVpp', k: 1e-3 }, ...(c.wave === 'noise' ? [] : [{ l: 'Vrms', k: r }, ...(c.load === '50' ? [{ l: 'dBm', k: (x: number) => Math.sqrt(0.05 * 10 ** (x / 10)) * r }] : [{ l: 'mVrms', k: r * 1e-3 }])])];
    case 'offset': return [{ l: 'V', k: 1 }, { l: 'mV', k: 1e-3 }];
    case 'phase': return [{ l: '°', k: 1 }];
    default: return [{ l: '%', k: 1 }];
  }
}
export function limits(g: GenState, f: Field, c: GenChannel): [number, number] {
  const pk = genPeak(c.load);
  switch (f) {
    case 'freq': return [1e-3, genFmax(g.model, c.wave)];
    case 'amp': return [GEN_MIN_VPP, 2 * (pk - Math.abs(c.offset))];
    case 'offset': { const m = pk - c.amp / 2; return [-m, m]; }
    case 'phase': return [0, 360];
    case 'duty': return [1, 99];
    default: return [0, 100];
  }
}
const RES: Record<Field, number> = { freq: 1e-6, amp: 1e-4, offset: 1e-4, phase: 0.1, duty: 0.1, symmetry: 0.1 };
export function setField(g: GenState, f: Field, v: number) {
  const c = g.ch[g.sel], [a, b] = limits(g, f, c), x = Math.min(b, Math.max(a, v));
  g.msg = x !== v ? `${v > b ? 'Upper' : 'Lower'} limit ${show(f, x).text} ${show(f, x).unit}` : '';
  c[f] = +(Math.round(x / RES[f]) * RES[f]).toPrecision(12);
}

/** digits as the display shows them; e0 is the power of ten of the first digit before the point */
export function show(f: Field, v: number): { text: string; unit: string; exp: number; dec: number } {
  const a = Math.abs(v);
  if (f === 'freq') { const [u, e] = a >= 1e6 ? ['MHz', 6] : a >= 1e3 ? ['kHz', 3] : ['Hz', 0]; const dec = 6; return { text: (v / 10 ** (e as number)).toFixed(dec), unit: u as string, exp: e as number, dec }; }
  if (f === 'amp' || f === 'offset') { const pp = f === 'amp' ? 'pp' : ''; return a >= 1 || (f === 'offset' && a === 0) ? { text: v.toFixed(3), unit: `V${pp}`, exp: 0, dec: 3 } : { text: (v * 1e3).toFixed(1), unit: `mV${pp}`, exp: -3, dec: 1 }; }
  return { text: v.toFixed(1), unit: f === 'phase' ? '°' : '%', exp: 0, dec: 1 };
}
export const digitRange = (f: Field, v: number): [number, number] => { const s = show(f, v); return [s.exp - s.dec, Math.max(s.exp, s.exp + s.text.replace('-', '').indexOf('.') - 1)]; };
const startDigit = (f: Field, v: number) => { const [lo, hi] = digitRange(f, v); return f === 'freq' ? hi - 1 >= lo ? hi - 1 : hi : hi; };

export function focus(g: GenState, f: Field) { g.field = f; g.entry = ''; g.msg = ''; g.menu = 'setting'; g.digit = startDigit(f, g.ch[g.sel][f]); }
export function select(g: GenState, i: 0 | 1) { g.sel = i; const fs = fieldsOf(g.ch[i].wave); if (!fs.includes(g.field as Field)) focus(g, fs[0]); g.entry = ''; g.msg = ''; }
export function setWave(g: GenState, w: GenWave) { const c = g.ch[g.sel]; c.wave = w; g.msg = ''; const m = genFmax(g.model, w); if (c.freq > m) setField(g, 'freq', c.freq); if (!fieldsOf(w).includes(g.field as Field)) { const k = g.msg; focus(g, fieldsOf(w)[0]); g.menu = 'wave'; g.msg = k; } }
/** changing the load rescales what the display shows; the generator's own voltage stays */
export function setLoad(g: GenState) { const c = g.ch[g.sel], k = c.load === 'HighZ' ? 0.5 : 2; c.load = c.load === 'HighZ' ? '50' : 'HighZ'; c.amp = +(c.amp * k).toPrecision(6); c.offset = +(c.offset * k).toPrecision(6); }

export function step(g: GenState, n: number, fine = false) {
  const f = g.field as Field, c = g.ch[g.sel], [lo, hi] = digitRange(f, c[f]), d = Math.min(hi, Math.max(lo, g.digit - (fine ? 1 : 0)));
  g.entry = ''; setField(g, f, c[f] + n * 10 ** d);
}
export function arrow(g: GenState, left: boolean) {
  if (g.entry) { if (left) g.entry = g.entry.slice(0, -1); return; }
  const [lo, hi] = digitRange(g.field as Field, g.ch[g.sel][g.field as Field]); g.digit = Math.min(hi, Math.max(lo, g.digit + (left ? 1 : -1)));
}
export function digit(g: GenState, k: string) {
  g.menu = 'setting'; g.msg = '';
  if (k === '±') { if (g.entry) g.entry = g.entry.startsWith('-') ? g.entry.slice(1) : `-${g.entry}`; else if (g.field === 'offset') setField(g, 'offset', -g.ch[g.sel].offset); return; }
  if (g.entry.length > 12 || (k === '.' && g.entry.includes('.'))) return;
  g.entry += k;
}
export interface Soft { l: string; v?: string; go: () => void; on?: boolean }
export function softkeys(g: GenState): (Soft | null)[] {
  const c = g.ch[g.sel];
  if (g.menu === 'wave') return WAVES.map((w) => ({ l: WNAME[w], on: c.wave === w, go: () => setWave(g, w) }));
  if (g.menu === 'utility') return [
    { l: 'Load', v: c.load === '50' ? '50 Ω' : 'High-Z', go: () => setLoad(g) },
    { l: 'Model', v: g.model.slice(3), go: () => { const i = GEN_MODELS.findIndex((m) => m.key === g.model); g.model = GEN_MODELS[(i + 1) % GEN_MODELS.length].key; g.msg = ''; for (const s of [0, 1] as const) { const o = g.sel; g.sel = s; const q = g.ch[s]; if (q.freq > genFmax(g.model, q.wave)) setField(g, 'freq', q.freq); g.sel = o; } } },
    { l: 'Copy', v: `CH${g.sel + 1}→${2 - g.sel}`, go: () => { g.ch[g.sel ? 0 : 1] = { ...c }; g.msg = `CH${g.sel + 1} settings copied`; } },
    { l: 'Reset', v: 'Default', go: () => preset(g) }];
  const f = g.field as Field;
  if (g.entry) return [...unitsOf(f, c).map((u) => ({ l: u.l, go: () => { const x = parseFloat(g.entry); g.entry = ''; if (Number.isFinite(x)) { const y = typeof u.k === 'function' ? u.k(x) : x * u.k; setField(g, f, y); g.digit = startDigit(f, c[f]); } } })), ...Array(5 - unitsOf(f, c).length).fill(null), { l: 'Cancel', go: () => { g.entry = ''; } }];
  return fieldsOf(c.wave).map((x) => ({ l: FIELD[x], on: x === f, go: () => focus(g, x) }));
}
export function preset(g: GenState) { const d = defaultGen(); Object.assign(g, d, { power: g.power, model: g.model }); }
